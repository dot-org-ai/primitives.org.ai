/- Standalone Lean 4 proof candidate for the already validated addition seam.
   Integer abstraction only; no scheduler model or production proof. -/
namespace ClosureAddition

def admittedInput (captured delta : Int) : Bool :=
  decide (-9007199254740991 ≤ captured ∧ captured ≤ 9007199254740991 ∧
  0 ≤ delta ∧ delta ≤ 9999)

def safeInteger (n : Int) : Bool :=
  decide (-9007199254740991 ≤ n ∧ n ≤ 9007199254740991)

inductive Step where
  | rejected
  | returned (value before after : Int)
  | invalid

-- Resolver has already converted an admitted argument or literal into delta.
def step (captured delta : Int) (fulfilled : Bool) : Step :=
  if admittedInput captured delta = true then
    if fulfilled = true then
      if safeInteger (captured + delta) = true then
        .returned (captured + delta) captured (captured + delta)
      else .invalid
    else .rejected
  else .invalid

theorem fulfilled_exact (captured delta : Int)
    (input : admittedInput captured delta = true) (output : safeInteger (captured + delta) = true) :
    step captured delta true =
      .returned (captured + delta) captured (captured + delta) := by
  simp [step, input, output]

theorem reject_no_write (captured delta : Int)
    (input : admittedInput captured delta = true) :
    step captured delta false = .rejected := by
  simp [step, input]

theorem overflow_no_write (captured delta : Int)
    (input : admittedInput captured delta = true) (output : safeInteger (captured + delta) = false) :
    step captured delta true = .invalid := by
  simp [step, input, output]

-- Semantic invariant only for two already distinct cells. This theorem
-- does not permute observation logs or authorize changing scheduler order.
def updateLeft (state : Int × Int) (d : Int) : Int × Int :=
  (state.1 + d, state.2)

def updateRight (state : Int × Int) (d : Int) : Int × Int :=
  (state.1, state.2 + d)

theorem independent_final_cells (state : Int × Int) (dLeft dRight : Int) :
    updateLeft (updateRight state dRight) dLeft =
    updateRight (updateLeft state dLeft) dRight := by
  cases state
  rfl

end ClosureAddition
