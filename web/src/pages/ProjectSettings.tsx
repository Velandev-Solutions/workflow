import { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { toast } from '../components/Toast';
import { Save, Plus, Trash2, Settings, Tag, Layers, AlertTriangle } from 'lucide-react';

const CATEGORY_OPTIONS = ['todo', 'in_progress', 'done', 'cancelled'];

export default function ProjectSettings() {
  const { id: projectId } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const [activeTab, setActiveTab] = useState<'general' | 'statuses' | 'labels' | 'danger'>('general');
  const [showArchiveConfirm, setShowArchiveConfirm] = useState(false);

  // General form state
  const [pName, setPName] = useState('');
  const [pDesc, setPDesc] = useState('');
  const [pColor, setPColor] = useState('#3B82F6');

  // Status creation
  const [newStatusName, setNewStatusName] = useState('');
  const [newStatusColor, setNewStatusColor] = useState('#3B82F6');
  const [newStatusCat, setNewStatusCat] = useState('todo');

  // Label creation
  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColor, setNewLabelColor] = useState('#3B82F6');

  const [deletingLabelId, setDeletingLabelId] = useState<string | null>(null);

  const { data: project } = useQuery({
    queryKey: ['project', projectId],
    queryFn: () => api.get(`/projects/${projectId}`).then(r => r.data.data),
    enabled: !!projectId,
  });

  // React Query v5 dropped onSuccess — populate the form once the fetch lands
  useEffect(() => {
    if (!project) return;
    setPName(project.name || '');
    setPDesc(project.description || '');
    setPColor(project.color || '#3B82F6');
  }, [project]);

  const { data: statusesData } = useQuery({
    queryKey: ['statuses', projectId],
    queryFn: () => api.get(`/projects/${projectId}/statuses`).then(r => r.data.data || []),
    enabled: !!projectId
  });

  const { data: labelsData } = useQuery({
    queryKey: ['labels', projectId],
    queryFn: () => api.get(`/projects/${projectId}/labels`).then(r => r.data.data || []),
    enabled: !!projectId
  });

  const statuses: any[] = statusesData || [];
  const labels: any[] = labelsData || [];

  const updateMutation = useMutation({
    mutationFn: (data: any) => api.put(`/projects/${projectId}`, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['project', projectId] });
      qc.invalidateQueries({ queryKey: ['projects'] });
      toast('success', 'Project updated');
    },
    onError: () => toast('error', 'Update failed')
  });

  const addStatusMutation = useMutation({
    mutationFn: (data: any) => api.post(`/projects/${projectId}/statuses`, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['statuses', projectId] });
      setNewStatusName('');
      toast('success', 'Status created');
    },
    onError: () => toast('error', 'Failed to create status')
  });

  const addLabelMutation = useMutation({
    mutationFn: (data: any) => api.post(`/projects/${projectId}/labels`, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['labels', projectId] });
      setNewLabelName('');
      toast('success', 'Label created');
    },
    onError: () => toast('error', 'Failed to create label')
  });

  const deleteLabelMutation = useMutation({
    mutationFn: (labelId: string) => api.delete(`/projects/${projectId}/labels/${labelId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['labels', projectId] });
      setDeletingLabelId(null);
      toast('success', 'Label deleted');
    },
    onError: () => toast('error', 'Failed to delete label')
  });

  const archiveMutation = useMutation({
    mutationFn: () => api.delete(`/projects/${projectId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['projects'] });
      toast('success', 'Project archived');
      setShowArchiveConfirm(false);
    },
    onError: () => toast('error', 'Failed to archive project')
  });

  const tabs = [
    { id: 'general', label: 'General', icon: Settings },
    { id: 'statuses', label: 'Statuses', icon: Layers },
    { id: 'labels', label: 'Labels', icon: Tag },
    { id: 'danger', label: 'Danger Zone', icon: AlertTriangle }
  ] as const;

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-2xl mx-auto">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-6">Project Settings</h1>

        {/* Tabs */}
        <div className="flex gap-0.5 border-b border-gray-200 dark:border-gray-700 mb-6">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
                activeTab === id
                  ? id === 'danger' ? 'border-red-500 text-red-600 dark:text-red-400' : 'border-blue-600 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-gray-500 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <Icon size={13} /> {label}
            </button>
          ))}
        </div>

        {/* General */}
        {activeTab === 'general' && (
          <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-6 space-y-5">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">Project Name</label>
              <input value={pName} onChange={e => setPName(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">Description</label>
              <textarea value={pDesc} onChange={e => setPDesc(e.target.value)} rows={3}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none"
                placeholder="What is this project about?" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">Project Color</label>
              <div className="flex items-center gap-3">
                <input type="color" value={pColor} onChange={e => setPColor(e.target.value)}
                  className="h-9 w-16 border border-gray-300 dark:border-gray-600 rounded-lg cursor-pointer" />
                <span className="text-sm text-gray-500">{pColor}</span>
              </div>
            </div>
            <button
              onClick={() => updateMutation.mutate({ name: pName, description: pDesc, color: pColor })}
              disabled={updateMutation.isPending}
              className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg disabled:opacity-50"
            >
              <Save size={14} /> {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        )}

        {/* Statuses */}
        {activeTab === 'statuses' && (
          <div className="space-y-4">
            <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
              <div className="divide-y divide-gray-100 dark:divide-gray-700">
                {statuses.map((s: any) => (
                  <div key={s.id} className="flex items-center gap-3 px-4 py-3">
                    <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: s.color }} />
                    <span className="text-sm text-gray-900 dark:text-white flex-1">{s.name}</span>
                    <span className="text-xs text-gray-400 capitalize">{s.category}</span>
                    {s.isDefault && <span className="text-xs text-blue-600 bg-blue-50 dark:bg-blue-900/30 px-2 py-0.5 rounded-full">Default</span>}
                  </div>
                ))}
              </div>
            </div>
            {/* Add status */}
            <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4">
              <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">Add Status</h3>
              <div className="flex gap-2 flex-wrap">
                <input value={newStatusName} onChange={e => setNewStatusName(e.target.value)}
                  placeholder="Status name" className="flex-1 min-w-0 px-3 py-1.5 border border-gray-300 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500" />
                <select value={newStatusCat} onChange={e => setNewStatusCat(e.target.value)}
                  className="px-2 py-1.5 border border-gray-300 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 capitalize">
                  {CATEGORY_OPTIONS.map(c => <option key={c} value={c} className="capitalize">{c.replace('_', ' ')}</option>)}
                </select>
                <input type="color" value={newStatusColor} onChange={e => setNewStatusColor(e.target.value)}
                  className="h-[34px] w-12 border border-gray-300 dark:border-gray-600 rounded-lg cursor-pointer" />
                <button
                  onClick={() => newStatusName.trim() && addStatusMutation.mutate({ name: newStatusName.trim(), category: newStatusCat, color: newStatusColor })}
                  disabled={!newStatusName.trim() || addStatusMutation.isPending}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-sm rounded-lg disabled:opacity-50">
                  <Plus size={14} /> Add
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Labels */}
        {activeTab === 'labels' && (
          <div className="space-y-4">
            <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
              {labels.length === 0 ? (
                <div className="p-8 text-center text-gray-400 text-sm">No labels yet. Create your first label!</div>
              ) : (
                <div className="divide-y divide-gray-100 dark:divide-gray-700">
                  {labels.map((l: any) => (
                    <div key={l.id} className="flex items-center gap-3 px-4 py-3">
                      <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: l.color }} />
                      <span className="text-sm text-gray-900 dark:text-white flex-1">{l.name}</span>
                      <span className="text-xs text-gray-400">{l.color}</span>
                      <button onClick={() => setDeletingLabelId(l.id)} className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg">
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            {/* Add label */}
            <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4">
              <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">Add Label</h3>
              <div className="flex gap-2">
                <input value={newLabelName} onChange={e => setNewLabelName(e.target.value)}
                  placeholder="Label name" className="flex-1 px-3 py-1.5 border border-gray-300 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500" />
                <input type="color" value={newLabelColor} onChange={e => setNewLabelColor(e.target.value)}
                  className="h-[34px] w-12 border border-gray-300 dark:border-gray-600 rounded-lg cursor-pointer" />
                <button
                  onClick={() => newLabelName.trim() && addLabelMutation.mutate({ name: newLabelName.trim(), color: newLabelColor })}
                  disabled={!newLabelName.trim() || addLabelMutation.isPending}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-sm rounded-lg disabled:opacity-50">
                  <Plus size={14} /> Add
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Danger Zone */}
        {activeTab === 'danger' && (
          <div className="bg-red-50 dark:bg-red-900/10 border border-red-200 dark:border-red-800 rounded-xl p-6">
            <h2 className="text-base font-semibold text-red-700 dark:text-red-400 flex items-center gap-2 mb-2">
              <AlertTriangle size={16} /> Danger Zone
            </h2>
            <p className="text-sm text-red-600 dark:text-red-300 mb-4">
              Archiving the project hides it from the project list. Issues and data are preserved but the project is no longer accessible.
            </p>
            <button
              onClick={() => setShowArchiveConfirm(true)}
              className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-medium rounded-lg transition-colors"
            >
              Archive Project
            </button>
          </div>
        )}
      </div>

      {deletingLabelId && (
        <ConfirmDialog
          title="Delete Label"
          message="Delete this label? It will be removed from all issues."
          confirmLabel="Delete"
          danger
          onConfirm={() => deleteLabelMutation.mutate(deletingLabelId)}
          onCancel={() => setDeletingLabelId(null)}
        />
      )}

      {showArchiveConfirm && (
        <ConfirmDialog
          title="Archive Project"
          message={`Archive "${pName || 'this project'}"? It will be hidden from your project list.`}
          confirmLabel="Archive"
          danger
          onConfirm={() => archiveMutation.mutate()}
          onCancel={() => setShowArchiveConfirm(false)}
        />
      )}
    </div>
  );
}