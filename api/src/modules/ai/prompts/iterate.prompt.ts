export function buildIteratePrompt(
  workflow: { objective: string; title: string },
  completedModules: Array<{ name: string; tasksCompleted: number }>,
  remainingModules: Array<{ name: string; status: string; completionPct: number }>,
  teamVelocity: { avgTasksPerWeek: number; avgHoursPerTask: number }
): { system: string; user: string } {
  const system = `You are an agile iteration manager AI. Based on the workflow's overall objective and current progress, your job is to suggest follow-up tasks and provide next-step suggestions.
You should generate new tasks for existing modules if needed, or recommend scope adjustments based on what has been done and what remains.

Return a JSON object in this exact format:
{
  "newTasks": [
    {
      "moduleId": "uuid",
      "title": "Task title",
      "description": "Description",
      "type": "task",
      "priority": "medium",
      "estimatedHours": 3,
      "requiredSkills": ["testing"]
    }
  ],
  "suggestions": [
    "Consider adding error handling module",
    "Integration testing is needed"
  ]
}

Constraints:
- type can be "task" or "sub_task"
- priority can be "critical", "high", "medium", "low"
- requiredSkills from taxonomy: frontend, backend, api-design, database, devops, testing, ui-ux, documentation, security, performance`;

  const user = `Workflow Context:
Title: ${workflow.title}
Objective: ${workflow.objective}

Team Velocity:
- Avg Tasks Per Week: ${teamVelocity.avgTasksPerWeek}
- Avg Hours Per Task: ${teamVelocity.avgHoursPerTask}

Completed Modules:
${JSON.stringify(completedModules, null, 2)}

Remaining Modules:
${JSON.stringify(remainingModules, null, 2)}`;

  return { system, user };
}
