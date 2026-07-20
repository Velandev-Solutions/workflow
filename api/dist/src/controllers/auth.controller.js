"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthController = void 0;
const AuthService_1 = require("../services/AuthService");
class AuthController {
    static async login(req, res) {
        try {
            const { email, password } = req.body;
            const data = await AuthService_1.AuthService.login(email, password);
            res.cookie('refresh_token', data.refreshToken, { httpOnly: true, maxAge: 7 * 24 * 60 * 60 * 1000 });
            res.json({ data: { token: data.token, user: data.user } });
        }
        catch (err) {
            res.status(400).json({ error: { code: 'AUTH_FAILED', message: err.message } });
        }
    }
    static async register(req, res) {
        try {
            const { name, email, password, orgName } = req.body;
            const data = await AuthService_1.AuthService.register(name, email, password, orgName);
            res.cookie('refresh_token', data.refreshToken, { httpOnly: true, maxAge: 7 * 24 * 60 * 60 * 1000 });
            res.status(201).json({ data: { token: data.token, user: data.user } });
        }
        catch (err) {
            res.status(400).json({ error: { code: 'REGISTRATION_FAILED', message: err.message } });
        }
    }
}
exports.AuthController = AuthController;
