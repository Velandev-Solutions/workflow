const fs = require('fs');
const path = require('path');
const comps = ['IssueCard', 'IssueModal', 'StatusBadge', 'PriorityBadge', 'MemberAvatar', 'KanbanColumn', 'SprintCard', 'ActivityFeed'];
fs.mkdirSync('./src/components', { recursive: true });
comps.forEach(c => {
  const content = `import React from 'react';

export function ${c}() {
  return <div className="p-2 border rounded m-1">${c}</div>;
}`;
  fs.writeFileSync(path.join('./src/components', `${c}.tsx`), content);
});
console.log('Components created');
