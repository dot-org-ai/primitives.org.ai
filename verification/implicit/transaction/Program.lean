import Lean.Data.Json

namespace GrantProgram
open Lean

-- The transaction owns every statement, its argument order and the eventual
-- JSON response. A read continues with the existence bit returned by SQLite.
inductive Program where
  | run (sql : String) (params : List String) (next : Program)
  | existsRow (sql : String) (params : List String) (next : Bool → Program)
  | reply (body : Json)
  | stop (code : UInt32)

def text (o : Json) (key : String) : String :=
  match o.getObjValD key with
  | .str s => s
  | _ => ""

def flag (o : Json) (key : String) : Bool :=
  match o.getObjValD key with
  | .bool b => b
  | _ => false

def bit (b : Bool) : String := if b then "1" else "0"

def lookup (table : Json) (permitted settled seen : Bool) : String :=
  text table (bit permitted ++ bit settled ++ bit seen)

def receipt (action tenant payment : String) : Json :=
  if action = "deny" then Json.mkObj [("status", .str "deny")]
  else Json.mkObj [("status", .str action),
    ("receipt", Json.mkObj [("tenant", .str tenant), ("payment", .str payment)])]

def grant (table input : Json) (fault : String) : Program :=
  let tenant := text input "tenant"
  let payment := text input "payment"
  let permitted := flag input "authorized" && decide (text input "actorTenant" = tenant)
  let params := [tenant, payment]
  .run "BEGIN IMMEDIATE" [] <|
    .existsRow "SELECT 1 FROM grants WHERE tenant=? AND payment=?" params fun seen =>
      let action := lookup table permitted (flag input "settled") seen
      let finish : Program :=
        if fault = "before-commit" then .stop 75
        else .run "COMMIT" [] <|
          if fault = "after-commit" then .stop 76
          else .reply (receipt action tenant payment)
      if action = "insert" then
        .run "INSERT INTO grants (tenant,payment) VALUES (?,?)" params finish
      else if action = "deny" ∨ action = "reuse" then finish
      else .stop 1

-- The remaining I/O bridge and actual SQLite engine are trusted boundaries.
def emit (value : Json) : IO Unit := do
  let out ← IO.getStdout
  out.putStrLn value.compress
  out.flush

def readMessage : IO Json := do
  IO.ofExcept (Json.parse (← (← IO.getStdin).getLine))

def command (op sql : String) (params : List String) : IO Bool := do
  emit (.arr #[.str op, .str sql, .arr (params.map Json.str).toArray])
  IO.ofExcept (← readMessage).getBool?

def drive : Program → IO UInt32
  | .run sql params next => do
    unless ← command "run" sql params do throw (IO.userError "SQL command failed")
    drive next
  | .existsRow sql params next => do
    drive (next (← command "exists" sql params))
  | .reply body => do
    emit (.arr #[.str "reply", body])
    return 0
  | .stop code => pure code

end GrantProgram

def main : IO UInt32 := do
  let message ← GrantProgram.readMessage
  GrantProgram.drive (GrantProgram.grant (message.getObjValD "table") (message.getObjValD "input")
    (GrantProgram.text message "fault"))
