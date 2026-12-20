/- Standalone proof candidate, not locally kernel-checked.
   Model only: a linked imported alias always points to the single provider
   cell, observables are naturals, writes and observations are total, no
   concurrency/errors/host effects. This does not model or verify parsers,
   actual JS evaluation, wire encoding, or executable interpreters. -/

namespace LiveCell

inductive SourceStmt
  | observeImport
  | callSetter (arg : Nat)

inductive Instruction
  | read
  | write (value : Nat)

structure SourceState where
  providerCell : Nat

def readImport (s : SourceState) : Nat := s.providerCell

def setter (_ : SourceState) (arg : Nat) : SourceState := ⟨arg⟩

def lowerStmt : SourceStmt → Instruction
  | .observeImport => .read
  | .callSetter arg => .write arg

def runSource : List SourceStmt → SourceState → List Nat × Nat
  | [], s => ([], s.providerCell)
  | .observeImport :: tail, s =>
    let (trace, final) := runSource tail s
    (readImport s :: trace, final)
  | .callSetter arg :: tail, s => runSource tail (setter s arg)

def runTarget : List Instruction → Nat → List Nat × Nat
  | [], cell => ([], cell)
  | .read :: tail, cell =>
    let (trace, final) := runTarget tail cell
    (cell :: trace, final)
  | .write value :: tail, _ => runTarget tail value

theorem trace_and_final_cell_preserved (commands : List SourceStmt)
    (s : SourceState) :
    runSource commands s = runTarget (commands.map lowerStmt) s.providerCell := by
  induction commands generalizing s with
  | nil => rfl
  | cons cmd tail ih =>
    cases cmd with
    | observeImport =>
      simp only [List.map_cons, lowerStmt, runSource, runTarget, readImport, ih]
    | callSetter arg =>
      simpa only [List.map_cons, lowerStmt, runSource, runTarget, setter] using ih (setter s arg)

end LiveCell
