export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { initScheduler, recoverInterruptedScheduledTasks } = await import('@/lib/scheduler')
    const recoveredTasks = await recoverInterruptedScheduledTasks()
    if (recoveredTasks > 0) {
      console.warn(`[startup] 已将 ${recoveredTasks} 个中断的定时任务标记为失败`)
    }
    initScheduler()
    const { recoverInterruptedSubagentTasks } = await import('@/lib/subagent')
    const recoveredSubagents = await recoverInterruptedSubagentTasks()
    if (recoveredSubagents > 0) {
      console.warn(`[startup] 已将 ${recoveredSubagents} 个中断的子任务标记为失败`)
    }
    const { recoverInterruptedTaskLoops } = await import('@/lib/task-loop')
    const recovered = await recoverInterruptedTaskLoops()
    if (recovered > 0) {
      console.warn(`[startup] 已将 ${recovered} 个中断的任务循环标记为失败`)
    }
    const { recoverInterruptedEvolutionRuns } = await import('@/lib/evolution/orchestrator')
    const recoveredEvolution = await recoverInterruptedEvolutionRuns()
    if (recoveredEvolution.count > 0) {
      console.warn(`[startup] 已将 ${recoveredEvolution.count} 个中断的 RSI 进化运行标记为失败`)
    }
  }
}
