import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, LineChart, Line, Legend
} from 'recharts';

const CHART_COLORS = ['#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6', '#EC4899', '#06B6D4'];

export default function Reports() {
  const { id: projectId } = useParams<{ id: string }>();
  const [activeTab, setActiveTab] = useState<'summary' | 'burndown' | 'velocity' | 'daily'>('summary');

  const { data: summaryData, isLoading: summaryLoading } = useQuery({
    queryKey: ['reports-summary', projectId],
    queryFn: () => api.get(`/reports/summary?projectId=${projectId}`).then(r => r.data.data),
    enabled: !!projectId
  });

  const { data: burndownData, isLoading: burndownLoading } = useQuery({
    queryKey: ['reports-burndown', projectId],
    queryFn: () => api.get(`/reports/burndown?projectId=${projectId}`).then(r => r.data.data),
    enabled: !!projectId && activeTab === 'burndown'
  });

  const { data: velocityData, isLoading: velocityLoading } = useQuery({
    queryKey: ['reports-velocity', projectId],
    queryFn: () => api.get(`/reports/velocity?projectId=${projectId}`).then(r => r.data.data),
    enabled: !!projectId && activeTab === 'velocity'
  });

  const { data: dailyReport, isLoading: dailyLoading } = useQuery({
    queryKey: ['reports-daily'],
    queryFn: () => api.get('/daily/reports').then(r => r.data.data),
    enabled: activeTab === 'daily'
  });

  const summary = summaryData || {};
  const statusData: any[] = summary.byStatus || [];
  const priorityData: any[] = summary.byPriority || [];
  const typeData: any[] = summary.byType || [];
  const burndown: any[] = burndownData?.burndown || [];
  const velocity: any[] = velocityData?.velocity || [];

  const tabs = ['summary', 'burndown', 'velocity', 'daily'] as const;

  const Card = ({ children, title }: { children: React.ReactNode; title: string }) => (
    <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-5">
      <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-4">{title}</h3>
      {children}
    </div>
  );

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-6xl mx-auto">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Reports</h1>
          <p className="text-gray-500 dark:text-gray-400 mt-1 text-sm">Analytics and insights for your project</p>
        </div>

        {/* Tab navigation */}
        <div className="flex gap-0.5 border-b border-gray-200 dark:border-gray-700 mb-6">
          {tabs.map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-5 py-2.5 text-sm font-medium border-b-2 transition-colors capitalize ${
                activeTab === tab
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-gray-500 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              {tab.charAt(0).toUpperCase() + tab.slice(1)}
            </button>
          ))}
        </div>

        {/* Summary tab */}
        {activeTab === 'summary' && (
          <div className="space-y-6">
            {summaryLoading ? (
              <div className="grid grid-cols-4 gap-4">
                {[...Array(4)].map((_, i) => (
                  <div key={i} className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-5 animate-pulse h-24" />
                ))}
              </div>
            ) : (
              <>
                {/* Stat cards */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  {[
                    { label: 'Total Issues', value: summary.total || 0, color: 'text-blue-600' },
                    { label: 'Completed', value: summary.completed || 0, color: 'text-green-600' },
                    { label: 'In Progress', value: summary.inProgress || 0, color: 'text-amber-600' },
                    { label: 'Overdue', value: summary.overdue || 0, color: 'text-red-600' }
                  ].map(s => (
                    <div key={s.label} className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-5">
                      <div className={`text-3xl font-bold mb-1 ${s.color}`}>{s.value}</div>
                      <div className="text-sm text-gray-500 dark:text-gray-400">{s.label}</div>
                    </div>
                  ))}
                </div>

                {/* Charts grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                  <Card title="By Status">
                    {statusData.length > 0 ? (
                      <ResponsiveContainer width="100%" height={200}>
                        <PieChart>
                          <Pie
                            data={statusData} dataKey="count" nameKey="status"
                            cx="50%" cy="50%" outerRadius={75} innerRadius={35}
                          >
                            {statusData.map((_: any, i: number) => (
                              <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                            ))}
                          </Pie>
                          <Tooltip />
                        </PieChart>
                      </ResponsiveContainer>
                    ) : <p className="text-sm text-gray-400 text-center py-8">No data yet</p>}
                  </Card>

                  <Card title="By Priority">
                    {priorityData.length > 0 ? (
                      <ResponsiveContainer width="100%" height={200}>
                        <BarChart data={priorityData} layout="vertical">
                          <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                          <XAxis type="number" fontSize={11} />
                          <YAxis type="category" dataKey="priority" fontSize={11} width={65} />
                          <Tooltip />
                          <Bar dataKey="count" fill="#3B82F6" radius={[0, 4, 4, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    ) : <p className="text-sm text-gray-400 text-center py-8">No data yet</p>}
                  </Card>

                  <Card title="By Type">
                    {typeData.length > 0 ? (
                      <ResponsiveContainer width="100%" height={200}>
                        <BarChart data={typeData}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                          <XAxis dataKey="type" fontSize={11} />
                          <YAxis fontSize={11} />
                          <Tooltip />
                          <Bar dataKey="count" fill="#8B5CF6" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    ) : <p className="text-sm text-gray-400 text-center py-8">No data yet</p>}
                  </Card>
                </div>
              </>
            )}
          </div>
        )}

        {/* Burndown tab */}
        {activeTab === 'burndown' && (
          <Card title="Sprint Burndown Chart">
            {burndownLoading ? (
              <div className="h-80 animate-pulse bg-gray-100 dark:bg-gray-700 rounded-lg" />
            ) : burndown.length > 0 ? (
              <ResponsiveContainer width="100%" height={350}>
                <LineChart data={burndown}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                  <XAxis dataKey="date" fontSize={11} />
                  <YAxis fontSize={11} />
                  <Tooltip />
                  <Legend />
                  <Line type="monotone" dataKey="remaining" stroke="#3B82F6" strokeWidth={2} dot={false} name="Remaining Points" />
                  <Line type="monotone" dataKey="ideal" stroke="#D1D5DB" strokeWidth={1.5} strokeDasharray="6 4" dot={false} name="Ideal" />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="py-20 text-center">
                <p className="text-gray-400 text-sm">No active sprint or no story points assigned.</p>
                <p className="text-gray-400 text-xs mt-1">Assign story points to sprint issues to see the burndown chart.</p>
              </div>
            )}
          </Card>
        )}

        {/* Velocity tab */}
        {activeTab === 'velocity' && (
          <Card title="Sprint Velocity">
            {velocityLoading ? (
              <div className="h-80 animate-pulse bg-gray-100 dark:bg-gray-700 rounded-lg" />
            ) : velocity.length > 0 ? (
              <ResponsiveContainer width="100%" height={350}>
                <BarChart data={velocity}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                  <XAxis dataKey="sprint" fontSize={11} />
                  <YAxis fontSize={11} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="committed" fill="#93C5FD" radius={[4, 4, 0, 0]} name="Committed" />
                  <Bar dataKey="completed" fill="#10B981" radius={[4, 4, 0, 0]} name="Completed" />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="py-20 text-center">
                <p className="text-gray-400 text-sm">No completed sprints yet.</p>
                <p className="text-gray-400 text-xs mt-1">Complete sprints with story points to track velocity.</p>
              </div>
            )}
          </Card>
        )}
        {/* Daily execution tab */}
        {activeTab === 'daily' && (
          <div className="space-y-6">
            {dailyLoading ? (
              <div className="h-64 animate-pulse bg-gray-100 dark:bg-gray-700 rounded-xl" />
            ) : dailyReport ? (
              <>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  {[
                    { label: 'Planned Tasks (7d)', value: dailyReport.totals?.plannedTasks ?? 0, color: 'text-blue-600' },
                    { label: 'Completion Rate', value: `${dailyReport.totals?.completionRate ?? 0}%`, color: 'text-emerald-600' },
                    { label: 'Planned / Logged hrs', value: `${dailyReport.totals?.plannedHours ?? 0}/${dailyReport.totals?.loggedHours ?? 0}h`, color: 'text-purple-600' },
                    { label: 'Carry-Overs', value: dailyReport.totals?.carryOvers ?? 0, color: 'text-amber-600' },
                  ].map(s => (
                    <div key={s.label} className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-5">
                      <div className={`text-2xl font-bold mb-1 ${s.color}`}>{s.value}</div>
                      <div className="text-xs text-gray-500 dark:text-gray-400">{s.label}</div>
                    </div>
                  ))}
                </div>

                <Card title="Daily Planned vs Logged Hours (Last 7 Days)">
                  <ResponsiveContainer width="100%" height={280}>
                    <BarChart data={dailyReport.byDay || []}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                      <XAxis dataKey="date" fontSize={11} />
                      <YAxis fontSize={11} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="plannedHours" fill="#3B82F6" radius={[4, 4, 0, 0]} name="Planned Hours" />
                      <Bar dataKey="loggedHours" fill="#10B981" radius={[4, 4, 0, 0]} name="Logged Hours" />
                    </BarChart>
                  </ResponsiveContainer>
                </Card>

                <Card title="Team Workload & Completion (Last 7 Days)">
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="text-left text-gray-400 border-b border-gray-100 dark:border-gray-700">
                        <tr>
                          <th className="pb-2 pr-4">Member</th>
                          <th className="pb-2 pr-4">Tasks Done</th>
                          <th className="pb-2 pr-4">Completion %</th>
                          <th className="pb-2 pr-4">Planned / Logged</th>
                          <th className="pb-2">Carry-Overs</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                        {(dailyReport.byMember || []).map((m: any) => (
                          <tr key={m.userId}>
                            <td className="py-2 pr-4 font-medium text-gray-900 dark:text-white">{m.name}</td>
                            <td className="py-2 pr-4 text-gray-600 dark:text-gray-300">{m.completedTasks} / {m.plannedTasks}</td>
                            <td className="py-2 pr-4 text-gray-600 dark:text-gray-300">{m.completionRate}%</td>
                            <td className="py-2 pr-4 text-gray-600 dark:text-gray-300">{m.plannedHours}h / {m.loggedHours}h</td>
                            <td className="py-2 text-amber-600">{m.carryOvers}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              </>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}