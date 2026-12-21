/- Dependency-free Lean 4 candidate; kernel execution pending. -/
namespace ShortCircuitEffects

inductive Value where
  | nil | flag (b : Bool) | count (n : Nat)

inductive Completion where
  | returned (v : Value)
  | thrown (v : Value)

inductive Op where
  | andThen | orElse | coalesce

def truthy : Value → Bool
  | .nil => false
  | .flag b => b
  | .count n => n != 0

def select : Op → Value → Bool
  | .andThen, v => truthy v
  | .orElse, v => !(truthy v)
  | .coalesce, .nil => true
  | .coalesce, _ => false

/-- A resumable effect tree; a reply to this particular pause supplies a
    fulfillment or a language throw, with no ambient host capability. -/
inductive Effects where
  | finish (c : Completion)
  | observe (event : Nat) (tail : Effects)
  | suspend (label : Nat) (resume : Completion → Effects)

def bindEffects : Effects → (Completion → Effects) → Effects
  | .finish c, k => k c
  | .observe event tail, k => .observe event (bindEffects tail k)
  | .suspend label resume, k => .suspend label (fun reply => bindEffects (resume reply) k)

inductive Source where
  | literal (v : Value)
  | raise (v : Value)
  | emit (event : Nat) (tail : Source)
  | await (label : Nat)
  | binary (op : Op) (left right : Source)

/-- The source turns the left expression into a free effect tree, then
    extends each completion with the source-language binary rule. -/
def sourceEffects : Source → Effects
  | .literal v => .finish (.returned v)
  | .raise v => .finish (.thrown v)
  | .emit event tail => .observe event (sourceEffects tail)
  | .await label => .suspend label Effects.finish
  | .binary op left right =>
    bindEffects (sourceEffects left) (fun c =>
      match c with
      | .thrown _ => .finish c
      | .returned v => if select op v then sourceEffects right else .finish c)

inductive Code where
  | complete (c : Completion)
  | write (event : Nat) (next : Code)
  | receive (label : Nat)
  | decideAfter (left : Code) (op : Op) (selected : Code)

def compile : Source → Code
  | .literal v => .complete (.returned v)
  | .raise v => .complete (.thrown v)
  | .emit event tail => .write event (compile tail)
  | .await label => .receive label
  | .binary op left right => .decideAfter (compile left) op (compile right)

/-- Target interpreter uses an explicit continuation parameter. A DECIDE
    frame is installed before the left code runs (and retained by RECEIVE). -/
def runCode : Code → (Completion → Effects) → Effects
  | .complete c, k => k c
  | .write event next, k => .observe event (runCode next k)
  | .receive label, k => .suspend label k
  | .decideAfter left op selected, k =>
    runCode left (fun c =>
      match c with
      | .thrown _ => k c
      | .returned v => if select op v then runCode selected k else k c)

/-- All finite syntax trees, every enclosing continuation. Equality preserves
    exact ordered observations, labeled suspensions, returned operands and
    thrown payloads across every modeled reply branch. -/
theorem preserve (e : Source) (k : Completion → Effects) :
    runCode (compile e) k = bindEffects (sourceEffects e) k := by
  induction e generalizing k with
  | literal v => rfl
  | raise v => rfl
  | emit event tail ih => simp only [compile, runCode, sourceEffects, bindEffects, ih]
  | await label => rfl
  | binary op left right leftIH rightIH =>
    simp only [compile, runCode, sourceEffects]
    rw [leftIH]
    -- Source sequencing composes two binds, target uses a single frame.
    have assoc : ∀ (t : Effects) (f : Completion → Effects),
        bindEffects (bindEffects t f) k =
        bindEffects t (fun c => bindEffects (f c) k) := by
      intro t f
      induction t with
      | finish c => rfl
      | observe event tail ih => simp only [bindEffects, ih]
      | suspend label resume ih =>
        simp only [bindEffects]
        apply congrArg (Effects.suspend label)
        funext reply
        exact ih reply
    rw [assoc]
    apply congrArg (bindEffects (sourceEffects left))
    funext c
    cases c with
    | thrown v => rfl
    | returned v =>
      cases h : select op v <;> simp [h, bindEffects, rightIH]

-- The exposed effects differ if a wrong implementation enters the bypassed
-- branch or replaces the left throw. These examples reduce without axioms.
example :
    runCode (compile (.binary .andThen (.literal (.flag false)) (.emit 7 (.await 9))))
      Effects.finish = .finish (.returned (.flag false)) := rfl

example :
    runCode (compile (.binary .orElse (.raise (.count 3)) (.emit 7 (.await 9))))
      Effects.finish = .finish (.thrown (.count 3)) := rfl

end ShortCircuitEffects
