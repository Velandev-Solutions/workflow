const fs = require('fs');
const path = require('path');

const srcDir = path.join(__dirname, 'src');

const fileMapping = {
    // Controllers
    'controllers/auth.controller.ts': 'modules/auth/auth.controller.ts',
    'controllers/invitations.controller.ts': 'modules/invitations/invitations.controller.ts',
    'controllers/issues.controller.ts': 'modules/issues/issues.controller.ts',
    'controllers/notifications.controller.ts': 'modules/notifications/notifications.controller.ts',
    'controllers/projects.controller.ts': 'modules/projects/projects.controller.ts',
    'controllers/reports.controller.ts': 'modules/reports/reports.controller.ts',
    'controllers/search.controller.ts': 'modules/search/search.controller.ts',
    'controllers/sprints.controller.ts': 'modules/sprints/sprints.controller.ts',
    'controllers/users.controller.ts': 'modules/users/users.controller.ts',
    // Routes
    'routes/auth.routes.ts': 'modules/auth/auth.routes.ts',
    'routes/invitations.routes.ts': 'modules/invitations/invitations.routes.ts',
    'routes/issues.routes.ts': 'modules/issues/issues.routes.ts',
    'routes/notifications.routes.ts': 'modules/notifications/notifications.routes.ts',
    'routes/projects.routes.ts': 'modules/projects/projects.routes.ts',
    'routes/reports.routes.ts': 'modules/reports/reports.routes.ts',
    'routes/search.routes.ts': 'modules/search/search.routes.ts',
    'routes/sprints.routes.ts': 'modules/sprints/sprints.routes.ts',
    'routes/users.routes.ts': 'modules/users/users.routes.ts',
    // Schemas
    'schemas/auth.schema.ts': 'modules/auth/auth.schema.ts',
    'schemas/issues.schema.ts': 'modules/issues/issues.schema.ts',
    'schemas/projects.schema.ts': 'modules/projects/projects.schema.ts',
    'schemas/sprints.schema.ts': 'modules/sprints/sprints.schema.ts',
    // Services
    'services/AuthService.ts': 'modules/auth/auth.service.ts',
    'services/IssueService.ts': 'modules/issues/issues.service.ts',
    'services/NotificationService.ts': 'modules/notifications/notifications.service.ts',
    'services/SprintService.ts': 'modules/sprints/sprints.service.ts',
    'services/EmailService.ts': 'shared/services/email.service.ts',
    'services/QueueService.ts': 'shared/services/queue.service.ts',
    // Middleware
    'middleware/authenticate.ts': 'shared/middleware/authenticate.ts',
    'middleware/authorize.ts': 'shared/middleware/authorize.ts',
    'middleware/errorHandler.ts': 'shared/middleware/errorHandler.ts',
    'middleware/projectAccess.ts': 'shared/middleware/projectAccess.ts',
    'middleware/validate.ts': 'shared/middleware/validate.ts',
    // Utils
    'utils/tokens.ts': 'shared/utils/tokens.ts',
    // Config and Server
    'config.ts': 'config.ts',
    'server.ts': 'server.ts',
};

// Also we need to track original module names without extensions for replacing imports
// Example: '../controllers/auth.controller' -> 'modules/auth/auth.controller'
const oldToNewModuleMap = {};
for (const [oldPath, newPath] of Object.entries(fileMapping)) {
    const oldMod = oldPath.replace(/\.ts$/, '');
    const newMod = newPath.replace(/\.ts$/, '');
    oldToNewModuleMap[oldMod] = newMod;
}

// Ensure dir exists
function ensureDir(filePath) {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
}

// Function to resolve old import path to new import path
function resolveImportPath(currentNewFilePath, oldImportPath, currentOldFilePath) {
    if (!oldImportPath.startsWith('.')) {
        return oldImportPath; // Absolute or node_modules
    }
    
    const currentOldDir = path.dirname(currentOldFilePath);
    let resolvedOldMod = path.join(currentOldDir, oldImportPath).replace(/\\/g, '/');
    
    // Check if it's in oldToNewModuleMap
    let mappedNewMod = oldToNewModuleMap[resolvedOldMod];
    
    // If not found, maybe it's just '../config' which is 'config'
    if (!mappedNewMod) {
        if (resolvedOldMod === 'config') {
            mappedNewMod = 'config';
        } else if (resolvedOldMod === 'server') {
            mappedNewMod = 'server';
        } else if (resolvedOldMod === 'shared/types') {
            mappedNewMod = 'shared/types/index';
        } else {
            console.warn(`Unmapped import: ${oldImportPath} resolved to ${resolvedOldMod} from ${currentOldFilePath}`);
            return oldImportPath;
        }
    }
    
    const currentNewDir = path.dirname(currentNewFilePath);
    let newRelPath = path.relative(currentNewDir, mappedNewMod).replace(/\\/g, '/');
    if (!newRelPath.startsWith('.')) {
        newRelPath = './' + newRelPath;
    }
    return newRelPath;
}

// Process files
for (const [oldPath, newPath] of Object.entries(fileMapping)) {
    const oldFullPath = path.join(srcDir, oldPath);
    if (!fs.existsSync(oldFullPath)) continue;
    
    let content = fs.readFileSync(oldFullPath, 'utf-8');
    
    // Replace imports
    // Matches: import ... from '...' or import ... from "..."
    content = content.replace(/(import\s+.*?from\s+['"])(.*?)(['"])/g, (match, p1, p2, p3) => {
        const newImportPath = resolveImportPath(newPath, p2, oldPath);
        return `${p1}${newImportPath}${p3}`;
    });
    
    // Special cases for server.ts which mounts routes
    if (oldPath === 'server.ts') {
        // server.ts has imports like: import authRoutes from './routes/auth.routes';
        content = content.replace(/(import\s+.*?\s+from\s+['"])(.*?)(['"])/g, (match, p1, p2, p3) => {
             const newImportPath = resolveImportPath(newPath, p2, oldPath);
             return `${p1}${newImportPath}${p3}`;
        });
    }
    
    const newFullPath = path.join(srcDir, newPath);
    ensureDir(newFullPath);
    fs.writeFileSync(newFullPath, content);
}

// Create shared/types/index.ts
const typesDir = path.join(srcDir, 'shared/types');
ensureDir(path.join(typesDir, 'index.ts'));
fs.writeFileSync(path.join(typesDir, 'index.ts'), "export type { AuthRequest } from '../middleware/authenticate';\n");

// Delete old directories
const dirsToDelete = ['controllers', 'routes', 'schemas', 'services', 'middleware', 'utils'];
for (const dir of dirsToDelete) {
    const fullDirPath = path.join(srcDir, dir);
    if (fs.existsSync(fullDirPath)) {
        fs.rmSync(fullDirPath, { recursive: true, force: true });
    }
}
console.log("Refactor complete.");
