-- Semantics of the bounded Record.select instruction stream. The first byte is
-- the language version. No Product data, host code or checker input is evaluated.
namespace RecordProgram

structure Program where
  provider : Nat
  branch : Bool → Bool → Bool → Nat
  writeFrom : Nat
  replayFrom : Nat

-- A valid decode fixes the order of reads and effect constructors. The build
-- checker separately validates the provider, decision function and operands.
def decode : List Nat → Option Program
  | [1, binding, 16, 17, 18, 19, 20, 21, a, b, c, d, e, f, g, h, 22, w, 23, r] =>
    some ⟨binding, fun seen same current =>
      if seen then
        if same then (if current then h else g) else (if current then f else e)
      else
        if same then (if current then d else c) else (if current then b else a), w, r⟩
  | _ => none

def approved (provider : Nat) (p : Program) : Bool :=
  (provider == 1 || provider == 2) && p.provider == provider &&
  p.writeFrom == 0 && p.replayFrom == 0 &&
  p.branch false false false == 0 && p.branch false false true == 1 &&
  p.branch false true false == 0 && p.branch false true true == 1 &&
  p.branch true false false == 2 && p.branch true false true == 2 &&
  p.branch true true false == 3 && p.branch true true true == 3

def accepts (provider : Nat) (bytes : List Nat) : Bool :=
  (decode bytes).any (approved provider)

-- Each private workspace contains an immutable edition and scoped committed
-- intents. The identifier uniquely determines all fields within an edition.
structure Scope where
  provider : Nat
  workspace : String
  edition : String
  deriving DecidableEq

structure Row where
  scope : Scope
  id : String
  deriving DecidableEq

structure Request where
  allowed : Bool
  scope : Scope
  key : String
  expected : Nat
  id : Option String  -- none is a clear

structure Intent where
  expected : Nat
  row : Option Row
  deriving DecidableEq

structure Receipt where
  version : Nat
  row : Option Row
  deriving DecidableEq

structure Entry where
  intent : Intent
  saved : Receipt

structure View where
  scope : Scope
  find : String → Option Row
  first : String → Option Entry
  head : Receipt

inductive Command where
  | reject (status : Nat)
  | append (key : String) (intent : Intent) (saved : Receipt)
  | reply (saved : Receipt)
  deriving DecidableEq

def execute (p : Program) (v : View) (r : Request) : Command :=
  if !r.allowed then .reject 403
  else if p.provider ≠ v.scope.provider ∨ r.scope ≠ v.scope then .reject 412
  else
    let found := r.id.bind v.find
    if r.id.isSome && found.isNone then .reject 404
    else
      let prior := v.first r.key
      let intent : Intent := ⟨r.expected, found⟩
      let same := decide (prior.map Entry.intent = some intent)
      let current := decide (r.expected = v.head.version)
      match p.branch prior.isSome same current with
      | 0 => .reject 412
      | 1 =>
        let selected := if p.writeFrom = 0 then found else v.head.row
        .append r.key ⟨r.expected, selected⟩ ⟨v.head.version + 1, selected⟩
      | 2 => .reject 409
      | 3 => match prior with
        | some old => .reply (if p.replayFrom = 0 then old.saved else v.head)
        | none => .reject 409
      | _ => .reject 500

def CorrectIndex (v : View) : Prop :=
  ∀ id row, v.find id = some row → row = ⟨v.scope, id⟩

-- Projection of a captured, immutable page to its record identifiers. This
-- finite search is independent of the postcondition. At the host boundary,
-- uniqueness makes the identifier determine the complete publisher row.
def lookup (scope : Scope) : List String → String → Option Row
  | [], _ => none
  | id :: ids, wanted =>
    if id = wanted then some ⟨scope, id⟩ else lookup scope ids wanted

theorem lookup_spec (scope : Scope) (ids : List String) (wanted : String) :
    lookup scope ids wanted = if wanted ∈ ids then some ⟨scope, wanted⟩ else none := by
  induction ids with
  | nil => simp [lookup]
  | cons id ids ih =>
    by_cases eq : id = wanted
    · simp [lookup, eq]
    · simp [lookup, eq, Ne.symm eq, ih]

theorem lookup_correct (scope : Scope) (ids : List String) :
    ∀ id row, lookup scope ids id = some row → row = ⟨scope, id⟩ := by
  intro id row hit
  rw [lookup_spec] at hit
  split at hit
  · exact (Option.some.inj hit).symm
  · contradiction

def Present (v : View) (r : Request) : Prop :=
  ∀ id, r.id = some id → v.find id ≠ none

def requested (r : Request) : Intent :=
  ⟨r.expected, r.id.map (Row.mk r.scope)⟩

-- Specify postconditions in terms of the REQUEST, never the host's selected
-- row or the candidate's table. Only an append changes the journal.
def required (v : View) (r : Request) : Command :=
  match v.first r.key with
  | some old => if old.intent = requested r then .reply old.saved else .reject 409
  | none => if r.expected = v.head.version then
      .append r.key (requested r) ⟨r.expected + 1, (requested r).row⟩
    else .reject 412

def Rules (p : Program) (provider : Nat) : Prop :=
  p.provider = provider ∧ p.writeFrom = 0 ∧ p.replayFrom = 0 ∧
  ∀ seen same current, p.branch seen same current =
    if seen then (if same then 3 else 2) else (if current then 1 else 0)

theorem checked (p : Program) (provider : Nat) (ok : approved provider p = true) :
    Rules p provider := by
  simp only [approved, Bool.and_eq_true, beq_iff_eq] at ok
  rcases ok with ⟨⟨⟨⟨⟨⟨⟨⟨⟨⟨⟨_, bound⟩, w⟩, r⟩, a⟩, b⟩, c⟩, d⟩, e⟩, f⟩, g⟩, h⟩
  refine ⟨bound, w, r, ?_⟩
  intro seen same current
  cases seen <;> cases same <;> cases current <;> assumption

theorem resolve (v : View) (r : Request) (index : CorrectIndex v)
    (scope : r.scope = v.scope) (existsRow : Present v r) :
    r.id.bind v.find = (requested r).row := by
  cases e : r.id with
  | none => simp [requested, e]
  | some id =>
    cases found : v.find id with
    | none => exact False.elim (existsRow id e found)
    | some row => simp [requested, e, found, scope, index id row found]

theorem sound (p : Program) (v : View) (r : Request)
    (rules : Rules p v.scope.provider) (index : CorrectIndex v)
    (authorized : r.allowed = true) (scope : r.scope = v.scope) (existsRow : Present v r) :
    execute p v r = required v r := by
  obtain ⟨binding, w, replay, dispatch⟩ := rules
  have resolved := resolve v r index scope existsRow
  have valid : (r.id.isSome && (r.id.bind v.find).isNone) = false := by
    rw [resolved]
    cases e : r.id <;> simp [requested, e]
  simp only [execute, authorized, Bool.not_true, Bool.false_eq_true, ↓reduceIte,
    binding, scope, ne_eq, not_true_eq_false, or_self, valid]
  simp only [resolved, dispatch, w, replay, ↓reduceIte]
  cases prior : v.first r.key with
  | none =>
    by_cases fresh : r.expected = v.head.version <;>
      simp [required, prior, fresh, requested]
  | some old =>
    by_cases same : old.intent = requested r <;> unfold requested at same <;>
      simp [required, prior, same, requested]

theorem refusals (p : Program) (v : View) (r : Request) :
    (r.allowed = false → execute p v r = .reject 403) ∧
    (r.allowed = true → p.provider ≠ v.scope.provider ∨ r.scope ≠ v.scope →
      execute p v r = .reject 412) ∧
    (r.allowed = true → p.provider = v.scope.provider → r.scope = v.scope →
      ∀ id, r.id = some id → v.find id = none → execute p v r = .reject 404) := by
  refine ⟨?_, ?_, ?_⟩
  · intro h
    simp [execute, h]
  · intro h mismatch
    simp [execute, h, mismatch]
  · intro h bound scope id requestedId miss
    simp [execute, h, bound, scope, requestedId, miss]

end RecordProgram
