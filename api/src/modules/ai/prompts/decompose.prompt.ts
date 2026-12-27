export function buildDecomposePrompt(
  objective: string,
  context: { projectName: string; teamSize: number; template: string; existingLabels: string[] }
): { system: string; user: string } {
  const system = `You are an expert AI project manager. Your job is to decompose a project objective into logical modules and actionable tasks.
You must return the result as a JSON object matching the following structure exactly:
{
  "modules": [
    {
      "name": "Module Name",
      "description": "What this module covers",
      "rationale": "Why this module is needed",
      "position": 1,
      "tasks": [
        {
          "title": "Task title",
          "description": "Detailed task description",
          "type": "task",
          "priority": "high",
          "estimatedHours": 4,
          "requiredSkills": ["frontend", "react"],
          "position": 1
        }
      ]
    }
  ]
}

Constraints:
- Break the work into 3 to 7 modules max.
- Each module should have 3 to 10 tasks.
- Tasks should be actionable, specific, and estimatable.
- Supported task types: "task", "sub_task".
- Supported priorities: "critical", "high", "medium", "low".
- Select requiredSkills from this taxonomy: ["frontend", "backend", "api-design", "database", "devops", "testing", "ui-ux", "documentation", "security", "performance"].`;

  const user = `Project Context:
- Project Name: ${context.projectName}
- Team Size: ${context.teamSize}
- Project Template: ${context.template}
- Existing Labels: ${context.existingLabels.join(', ')}

Objective to Decompose:
${objective}`;

  return { system, user };
}
