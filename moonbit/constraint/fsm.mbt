///|
#derive(Eq, Debug)
pub(all) enum AgentRunState {
  Idle
  Thinking
  Acting
  Observing
  Responding
  Error
  Done
}

///|
pub(all) struct StateHistoryEntry {
  from : AgentRunState
  to : AgentRunState
  timestamp : Int32
  reason : String?
}

///|
pub(all) struct StateMachine {
  mut currentState : AgentRunState
  history : Array[StateHistoryEntry]
  maxTransitions : Int32
}

///|
pub(all) suberror ConstraintError {
  IllegalTransition(AgentRunState, AgentRunState)
  MaxTransitionsExceeded(Int32)
}

///|
pub fn isLegalTransition(from : AgentRunState, to : AgentRunState) -> Bool {
  match (from, to) {
    (Idle, Thinking) => true
    (Thinking, Acting | Responding | Error) => true
    (Acting, Observing | Error) => true
    (Observing, Thinking | Responding | Error) => true
    (Responding, Done | Error) => true
    (Error, Idle | Done) => true
    (Done, Idle) => true
    _ => false
  }
}

///|
pub fn parseAgentRunState(value : String) -> AgentRunState? {
  match value {
    "idle" => Some(Idle)
    "thinking" => Some(Thinking)
    "acting" => Some(Acting)
    "observing" => Some(Observing)
    "responding" => Some(Responding)
    "error" => Some(Error)
    "done" => Some(Done)
    _ => None
  }
}

///|
pub fn newStateMachine(
  initialState~ : AgentRunState = Idle,
  maxTransitions~ : Int32 = 8,
) -> StateMachine {
  { currentState: initialState, history: [], maxTransitions, }
}

///|
pub fn StateMachine::getCurrentState(self : StateMachine) -> AgentRunState {
  self.currentState
}

///|
pub fn StateMachine::canTransitionTo(
  self : StateMachine,
  to : AgentRunState,
) -> Bool {
  isLegalTransition(self.currentState, to)
}

///|
pub fn StateMachine::transition(
  self : StateMachine,
  to : AgentRunState,
  reason? : String,
  timestamp~ : Int32 = 0,
) -> Unit raise ConstraintError {
  if !self.canTransitionTo(to) {
    raise IllegalTransition(self.currentState, to)
  }
  if self.history.length() >= self.maxTransitions {
    raise MaxTransitionsExceeded(self.maxTransitions)
  }
  self.history.push({ from: self.currentState, to, timestamp, reason, })
  self.currentState = to
}

///|
pub fn StateMachine::getHistory(
  self : StateMachine,
) -> Array[StateHistoryEntry] {
  self.history.copy()
}

///|
pub fn StateMachine::getTransitionCount(self : StateMachine) -> Int32 {
  self.history.length()
}

///|
pub fn StateMachine::reset(
  self : StateMachine,
  state~ : AgentRunState = Idle,
) -> Unit {
  self.currentState = state
  self.history.clear()
}

///|
pub fn StateMachine::isExhausted(self : StateMachine) -> Bool {
  self.history.length() >= self.maxTransitions
}

///|
pub fn StateMachine::getMaxTransitions(self : StateMachine) -> Int32 {
  self.maxTransitions
}
