"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthService = void 0;
const bcrypt_1 = __importDefault(require("bcrypt"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const server_1 = require("../server");
const config_1 = require("../config");
class AuthService {
    static async login(email, password) {
        const user = await server_1.prisma.user.findUnique({ where: { email } });
        if (!user)
            throw new Error('Invalid credentials');
        const isValid = await bcrypt_1.default.compare(password, user.passwordHash);
        if (!isValid)
            throw new Error('Invalid credentials');
        const token = jsonwebtoken_1.default.sign({ userId: user.id }, config_1.config.jwtSecret, { expiresIn: '15m' });
        const refreshToken = jsonwebtoken_1.default.sign({ userId: user.id }, config_1.config.jwtRefreshSecret, { expiresIn: '7d' });
        await server_1.prisma.refreshToken.create({
            data: {
                userId: user.id,
                tokenHash: refreshToken,
                expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
            }
        });
        return { token, refreshToken, user: { id: user.id, email: user.email, name: user.name } };
    }
    static async register(name, email, password, orgName) {
        const existing = await server_1.prisma.user.findUnique({ where: { email } });
        if (existing)
            throw new Error('User already exists');
        const passwordHash = await bcrypt_1.default.hash(password, 10);
        const user = await server_1.prisma.user.create({
            data: { name, email, passwordHash }
        });
        const org = await server_1.prisma.organization.create({
            data: {
                name: orgName,
                slug: orgName.toLowerCase().replace(/[^a-z0-9]/g, '-') + '-' + Date.now()
            }
        });
        await server_1.prisma.orgMember.create({
            data: { orgId: org.id, userId: user.id, role: 'owner' }
        });
        const token = jsonwebtoken_1.default.sign({ userId: user.id }, config_1.config.jwtSecret, { expiresIn: '15m' });
        const refreshToken = jsonwebtoken_1.default.sign({ userId: user.id }, config_1.config.jwtRefreshSecret, { expiresIn: '7d' });
        return { token, refreshToken, user: { id: user.id, email: user.email, name: user.name } };
    }
}
exports.AuthService = AuthService;
