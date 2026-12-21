-- Unchecked candidate. Standard Lean only; no Mathlib, extraction or runtime claim.
namespace BoundedQueue

structure Reply where
  site : Nat
  ordinal : Nat
  value : Nat
  deriving DecidableEq, Repr

inductive Src where
  | ret
  | initialize (value : Nat) (rest : Src)
  | observe (marker : Nat) (rest : Src)
  | await (site : Nat) (rest : Src)
  deriving Repr

inductive Op where
  | ret
  | push (value : Nat)
  | emit (marker : Nat)
  | request (site : Nat)
  deriving Repr

inductive Stop where
  | returned (value : Nat)
  | waiting (site ordinal : Nat)
  | invalid
  deriving DecidableEq, Repr

structure Result where
  stop : Stop
  log : List Nat
  unused : List Reply
  deriving DecidableEq, Repr

def emit (marker : Nat) (r : Result) : Result := { r with log := marker :: r.log }

def compile : Src → List Op
  | .ret => [.ret]
  | .initialize n k => .push n :: compile k
  | .observe m k => .emit m :: compile k
  | .await s k => .request s :: compile k

-- Source owns an optional local, not a stack or a pending machine frame.
def source : Src → Option Nat → Nat → List Reply → Result
  | .ret, some v, _, q => ⟨.returned v, [], q⟩
  | .ret, none, _, q => ⟨.invalid, [], q⟩
  | .initialize v k, none, n, q => source k (some v) n q
  | .initialize _ _, some _, _, q => ⟨.invalid, [], q⟩
  | .observe m k, cell, n, q => emit m (source k cell n q)
  | .await _ _, none, _, q => ⟨.invalid, [], q⟩
  | .await s _, some _, n, [] => ⟨.waiting s n, [], []⟩
  | .await s k, some _, n, r :: q =>
      if r.site = s ∧ r.ordinal = n then source k (some r.value) (n + 1) q
      else ⟨.waiting s n, [], r :: q⟩

-- A wire-independent target protocol models an explicit held request and
-- translates the initialized frame to a one-slot stack.
structure Demand where
  site : Nat
  ordinal : Nat

def delivery (d : Demand) (q : List Reply) : Option (Nat × List Reply) :=
  match q with
  | [] => none
  | r :: tail =>
      if d.site = r.site ∧ d.ordinal = r.ordinal then some (r.value, tail) else none

def target : List Op → List Nat → Nat → List Reply → Result
  | [], _, _, q => ⟨.invalid, [], q⟩
  | .ret :: _, [v], _, q => ⟨.returned v, [], q⟩
  | .ret :: _, _, _, q => ⟨.invalid, [], q⟩
  | .push v :: k, [], n, q => target k [v] n q
  | .push _ :: _, _ :: _, _, q => ⟨.invalid, [], q⟩
  | .emit m :: k, stack, n, q => emit m (target k stack n q)
  | .request s :: k, [_], n, q =>
      match delivery ⟨s, n⟩ q with
      | some (value, rest) => target k [value] (n + 1) rest
      | none => ⟨.waiting s n, [], q⟩
  | .request _ :: _, _, _, q => ⟨.invalid, [], q⟩

def stackOf : Option Nat → List Nat
  | none => []
  | some value => [value]

-- Includes exact ordered observation, returned/waiting result and unused queue.
theorem compiled_agrees (e : Src) (cell : Option Nat) (ordinal : Nat) (q : List Reply) :
    target (compile e) (stackOf cell) ordinal q = source e cell ordinal q := by
  induction e generalizing cell ordinal q with
  | ret => cases cell <;> simp [compile, target, source, stackOf]
  | initialize v rest ih => cases cell <;> simp [compile, target, source, stackOf, ih]
  | observe m rest ih => simp [compile, target, source, ih]
  | await s rest ih =>
      cases cell with
      | none => simp [compile, target, source, stackOf]
      | some v =>
          cases q with
          | nil => simp [compile, target, source, stackOf, delivery]
          | cons r tail =>
              by_cases h : r.site = s ∧ r.ordinal = ordinal
              · have flip : s = r.site ∧ ordinal = r.ordinal := ⟨h.1.symm, h.2.symm⟩
                simp [compile, target, source, stackOf, delivery, h, flip, ih]
              · have flip : ¬(s = r.site ∧ ordinal = r.ordinal) :=
                    fun t => h ⟨t.1.symm, t.2.symm⟩
                simp [compile, target, source, stackOf, delivery, h, flip]

-- Progress means this ONE eligible delivery steps, not eventual arrival.
theorem matching_head_consumed (s n v : Nat) (tail : List Reply) :
    delivery ⟨s, n⟩ (⟨s, n, v⟩ :: tail) = some (v, tail) := by
  simp [delivery]

theorem nonmatching_head_held (d : Demand) (r : Reply) (tail : List Reply)
    (h : ¬(d.site = r.site ∧ d.ordinal = r.ordinal)) :
    delivery d (r :: tail) = none := by
  simp [delivery, h]

end BoundedQueue
