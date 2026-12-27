import { ResponsiveContainer, RadarChart, PolarGrid, PolarAngleAxis, Radar, Tooltip } from 'recharts';

interface SkillRadarProps {
  skills: Array<{ skill: string; proficiency: number }>;
}

export function SkillRadar({ skills }: SkillRadarProps) {
  if (!skills || skills.length === 0) {
    return <div className="h-48 flex items-center justify-center text-sm text-gray-500">No skill data available</div>;
  }

  // Cap at max 8 skills for readable radar chart, take top proficiency
  const chartData = [...skills]
    .sort((a, b) => b.proficiency - a.proficiency)
    .slice(0, 8)
    .map(s => ({
      subject: s.skill,
      A: s.proficiency * 10, // Scale 1-10 to 10-100 for better chart look
      fullMark: 100
    }));

  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <RadarChart cx="50%" cy="50%" outerRadius="70%" data={chartData}>
          <PolarGrid stroke="#e5e7eb" />
          <PolarAngleAxis 
            dataKey="subject" 
            tick={{ fill: '#6b7280', fontSize: 11 }}
          />
          <Radar
            name="Proficiency"
            dataKey="A"
            stroke="#8b5cf6"
            fill="#8b5cf6"
            fillOpacity={0.5}
          />
          <Tooltip 
            formatter={(value) => [(Number(value) / 10).toFixed(1), 'Level (1-10)']}
            contentStyle={{ borderRadius: '8px', fontSize: '12px' }}
          />
        </RadarChart>
      </ResponsiveContainer>
    </div>
  );
}
