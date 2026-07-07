import { describe, it, expect } from 'vitest'
import {
  StateMachine,
  IllegalTransitionError,
  MaxTransitionsExceededError,
  LEGAL_TRANSITIONS,
  type AgentRunState,
} from '@/lib/constraint/fsm'
import { createConstraintEngine, ConstraintEngine, type ActionFn } from '@/lib/constraint'

describe('FSM 状态机', () => {
  it('默认状态为 idle', () => {
    const fsm = new StateMachine()
    expect(fsm.getCurrentState()).toBe('idle')
    expect(fsm.getTransitionCount()).toBe(0)
    expect(fsm.isExhausted()).toBe(false)
  })

  it('支持自定义初始状态', () => {
    const fsm = new StateMachine({ initialState: 'thinking' })
    expect(fsm.getCurrentState()).toBe('thinking')
  })

  it('合法转换应成功并记录历史', () => {
    const fsm = new StateMachine()
    fsm.transition('thinking')
    expect(fsm.getCurrentState()).toBe('thinking')
    fsm.transition('acting')
    expect(fsm.getCurrentState()).toBe('acting')
    fsm.transition('observing')
    expect(fsm.getCurrentState()).toBe('observing')

    const history = fsm.getHistory()
    expect(history).toHaveLength(3)
    expect(history[0].from).toBe('idle')
    expect(history[0].to).toBe('thinking')
    expect(history[2].from).toBe('acting')
    expect(history[2].to).toBe('observing')
  })

  it('非法转换应抛 IllegalTransitionError', () => {
    const fsm = new StateMachine()
    fsm.transition('thinking')
    expect(() => fsm.transition('done')).toThrow(IllegalTransitionError)
    expect(() => fsm.transition('done')).toThrow('非法状态转换：thinking → done')
  })

  it('超出最大转换次数应抛 MaxTransitionsExceededError', () => {
    const fsm = new StateMachine({ maxTransitions: 2 })
    fsm.transition('thinking')
    fsm.transition('acting')
    expect(fsm.getTransitionCount()).toBe(2)
    expect(() => fsm.transition('observing')).toThrow(MaxTransitionsExceededError)
    expect(() => fsm.transition('observing')).toThrow('超出最大状态转换次数限制：2')
  })

  it('canTransitionTo 应正确判断', () => {
    const fsm = new StateMachine()
    expect(fsm.canTransitionTo('thinking')).toBe(true)
    expect(fsm.canTransitionTo('acting')).toBe(false)
    fsm.transition('thinking')
    expect(fsm.canTransitionTo('acting')).toBe(true)
    expect(fsm.canTransitionTo('thinking')).toBe(false)
  })

  it('reset 应清空历史并重置状态', () => {
    const fsm = new StateMachine()
    fsm.transition('thinking')
    fsm.transition('acting')
    expect(fsm.getTransitionCount()).toBe(2)

    fsm.reset()
    expect(fsm.getCurrentState()).toBe('idle')
    expect(fsm.getTransitionCount()).toBe(0)
    expect(fsm.getHistory()).toEqual([])

    fsm.reset('done')
    expect(fsm.getCurrentState()).toBe('done')
  })

  it('getMaxTransitions 应返回配置值', () => {
    expect(new StateMachine().getMaxTransitions()).toBe(8)
    expect(new StateMachine({ maxTransitions: 42 }).getMaxTransitions()).toBe(42)
  })

  it('LEGAL_TRANSITIONS 应覆盖所有状态', () => {
    const states: AgentRunState[] = ['idle', 'thinking', 'acting', 'observing', 'responding', 'error', 'done']
    for (const state of states) {
      expect(LEGAL_TRANSITIONS[state]).toBeDefined()
      expect(LEGAL_TRANSITIONS[state].length).toBeGreaterThan(0)
    }
  })
})

describe('ConstraintEngine 约束引擎', () => {
  it('createConstraintEngine 应返回 ConstraintEngine 实例', () => {
    const engine = createConstraintEngine({ agentId: 'agent-1' })
    expect(engine).toBeInstanceOf(ConstraintEngine)
    expect(engine.getState()).toBe('idle')
  })

  it('run 应执行 action 并返回成功结果', async () => {
    const engine = createConstraintEngine({ agentId: 'agent-1' })
    const action: ActionFn = () => ({ value: 42 })
    const result = await engine.run(action, { action: 'test' })

    expect(result.success).toBe(true)
    expect(result.result).toEqual({ value: 42 })
    expect(result.blocked).toBe(false)
    expect(result.error).toBeUndefined()
    expect(result.state).toBe('observing')
    expect(result.history).toHaveLength(1)
  })

  it('run 应触发 pre-action hook 拦截', async () => {
    const engine = createConstraintEngine({ agentId: 'agent-1' })
    engine.hooks.register('pre-action', () => ({ allow: false, reason: '被测试拦截' }))

    const action: ActionFn = () => 'should not run'
    const result = await engine.run(action, { action: 'blocked' })

    expect(result.success).toBe(false)
    expect(result.blocked).toBe(true)
    expect(result.blockReason).toBe('被测试拦截')
    expect(result.result).toBeUndefined()
    expect(engine.getState()).toBe('idle')
  })

  it('run 应捕获 action 异常并进入 error 状态', async () => {
    const engine = createConstraintEngine({ agentId: 'agent-1' })
    const action: ActionFn = () => {
      throw new Error('action failed')
    }
    const result = await engine.run(action, { action: 'fail' })

    expect(result.success).toBe(false)
    expect(result.error).toBe('action failed')
    expect(result.state).toBe('error')
  })

  it('run 应在历史记录中保留 action 上下文', async () => {
    const engine = createConstraintEngine({ agentId: 'agent-1' })
    await engine.run(() => 'ok', {
      action: 'tool_call',
      toolName: 'shell',
      args: { command: 'echo hi' },
    })

    const history = engine.getHistory()
    expect(history[0].action).toBe('tool_call')
    expect(history[0].toolName).toBe('shell')
    expect(history[0].args).toEqual({ command: 'echo hi' })
    expect(history[0].result).toBe('ok')
  })

  it('think / respond / finish 应推进状态机', () => {
    const engine = createConstraintEngine({ agentId: 'agent-1' })
    engine.think('开始思考')
    expect(engine.getState()).toBe('thinking')
    engine.respond('生成回复')
    expect(engine.getState()).toBe('responding')
    engine.finish('完成')
    expect(engine.getState()).toBe('done')
  })

  it('超过 maxTransitions 应被拦截', async () => {
    const engine = createConstraintEngine({ agentId: 'agent-1', maxTransitions: 1 })
    const result = await engine.run(() => 'step1', { action: 's1' })

    expect(result.success).toBe(false)
    expect(result.blocked).toBe(true)
    expect(result.blockReason).toContain('超出最大状态转换次数限制')
  })

  it('critical 检测应默认阻断成功', async () => {
    const engine = createConstraintEngine({
      agentId: 'agent-1',
      detectors: [
        () => ({
          detected: true,
          severity: 'critical',
          message: '检测到严重异常',
        }),
      ],
    })
    const result = await engine.run(() => 'ok', { action: 'critical-test' })

    expect(result.success).toBe(false)
    expect(result.blocked).toBe(true)
    expect(result.hasCriticalDetection).toBe(true)
    expect(result.detections[0].severity).toBe('critical')
  })

  it('blockOnCriticalDetection=false 时不阻断', async () => {
    const engine = createConstraintEngine({
      agentId: 'agent-1',
      detectors: [
        () => ({
          detected: true,
          severity: 'critical',
          message: '检测到严重异常',
        }),
      ],
      blockOnCriticalDetection: false,
    })
    const result = await engine.run(() => 'ok', { action: 'critical-test' })

    expect(result.success).toBe(true)
    expect(result.blocked).toBe(false)
  })

  it('reset 应清空引擎状态与历史', async () => {
    const engine = createConstraintEngine({ agentId: 'agent-1' })
    await engine.run(() => 'ok', { action: 's1' })
    expect(engine.getHistory()).toHaveLength(1)

    engine.reset()
    expect(engine.getState()).toBe('idle')
    expect(engine.getHistory()).toHaveLength(0)
  })

  it('hook 可修改上下文', async () => {
    const engine = createConstraintEngine({ agentId: 'agent-1' })
    engine.hooks.register('pre-action', () => ({
      allow: true,
      modify: { toolName: 'modified-tool' },
    }))

    const result = await engine.run(() => 'ok', { action: 'modify-test' })
    expect(result.success).toBe(true)
    expect(engine.getHistory()[0].toolName).toBe('modified-tool')
  })

  it('post-action hook 应被调用', async () => {
    const engine = createConstraintEngine({ agentId: 'agent-1' })
    let called = false
    engine.hooks.register('post-action', () => {
      called = true
    })

    await engine.run(() => 'ok', { action: 'post-test' })
    expect(called).toBe(true)
  })
})
