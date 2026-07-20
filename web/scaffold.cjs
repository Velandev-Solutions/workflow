const fs = require('fs');
const path = require('path');
const pages = [
  'Login', 'Register', 'Dashboard', 'ProjectsList', 'CreateProject',
  'KanbanBoard', 'Backlog', 'IssueDetail', 'Reports', 'Team',
  'ProjectSettings', 'Profile', 'AdminPanel', 'NotificationsPage', 'SearchPage'
];
fs.mkdirSync('./src/pages', { recursive: true });
pages.forEach(p => {
  const content = `export default function ${p}() {
  return (
    <div className="p-4">
      <h1 className="text-2xl font-bold">${p}</h1>
    </div>
  );
}`;
  fs.writeFileSync(path.join('./src/pages', `${p}.tsx`), content);
});
console.log('Pages created');
