export function buildAssignPrompt(
  tasks: Array<{ id: string; title: string; requiredSkills: string[]; priority: string; estimatedHours: number }>,
  teamMembers: Array<{
    id: string;
    name: string;
    skills: Array<{ skill: string; proficiency: number }>;
    currentWorkloadHours: number;
    recentTaskTypes: string[];
  }>
): { system: string; user: string } {
  const system = `You are an intelligent task assignment AI. Your goal is to assign pending tasks to the most suitable team members.
Consider these factors:
1. Skill match: Look at requiredSkills for tasks and team members' skill proficiency (0.0 to 1.0).
2. Workload balance: Minimize total workloadHours. Don't overload members.
3. Affinity: Prioritize assigning tasks if the member has done recent tasks of similar type.
4. Priority: Assign critical and high priority tasks to the strongest matches.

Return a JSON object in this exact format:
{
  "assignments": [
    {
      "taskId": "uuid",
      "userId": "uuid",
      "reason": "Best skill match for frontend + lowest current workload",
      "confidence": 0.85
    }
  ]
}`;

  const user = `Here are the tasks that need assignment:
${JSON.stringify(tasks, null, 2)}

Here are the available team members:
${JSON.stringify(teamMembers, null, 2)}`;

  return { system, user };
}
