// ====================================================
// 9 behavior detectors powered by the MoonBit constraint runtime.
// ====================================================

import type { AgentRunState } from './fsm'
import { runMoonBitDetector, runMoonBitDetectors } from './moonbit-runtime'

export type Severity = 'low' | 'medium' | 'high' | 'critical'

export interface DetectionResult {
  detected: boolean
  severity: Severity
  message: string
  suggestion?: string
}

export interface RunHistoryEntry {
  state: AgentRunState
  action?: string
  toolName?: string
  args?: Record<string, unknown>
  result?: unknown
  error?: string
  tokensUsed?: number
  timestamp: number
  claimedToolCall?: string
  claimedResult?: string
  taskComplete?: boolean
  responseLength?: number
  scopeTags?: string[]
}

export type Detector = (...args: [RunHistoryEntry[]]) => DetectionResult

type DetectorName =
  | 'laziness'
  | 'brute-force'
  | 'overreach'
  | 'hallucination'
  | 'loop'
  | 'token-waste'
  | 'context-loss'
  | 'premature-termination'
  | 'scope-creep'

function detector(name: DetectorName): Detector {
  return (...args) => runMoonBitDetector(name, args[0])
}

export const detectLaziness = detector('laziness')
export const detectBruteForce = detector('brute-force')
export const detectOverreach = detector('overreach')
export const detectHallucination = detector('hallucination')
export const detectLoop = detector('loop')
export const detectTokenWaste = detector('token-waste')
export const detectContextLoss = detector('context-loss')
export const detectPrematureTermination = detector('premature-termination')
export const detectScopeCreep = detector('scope-creep')

export const ALL_DETECTORS: Detector[] = [
  detectLaziness,
  detectBruteForce,
  detectOverreach,
  detectHallucination,
  detectLoop,
  detectTokenWaste,
  detectContextLoss,
  detectPrematureTermination,
  detectScopeCreep,
]

export function runAllDetectors(
  history: RunHistoryEntry[]
): DetectionResult[] {
  return runMoonBitDetectors(history)
}
