"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const auth_controller_1 = require("../controllers/auth.controller");
const validate_1 = require("../middleware/validate");
const zod_1 = require("zod");
const router = (0, express_1.Router)();
const loginSchema = zod_1.z.object({
    body: zod_1.z.object({
        email: zod_1.z.string().email(),
        password: zod_1.z.string().min(6)
    })
});
const registerSchema = zod_1.z.object({
    body: zod_1.z.object({
        name: zod_1.z.string().min(2),
        email: zod_1.z.string().email(),
        password: zod_1.z.string().min(6),
        orgName: zod_1.z.string().min(2)
    })
});
router.post('/login', (0, validate_1.validate)(loginSchema), auth_controller_1.AuthController.login);
router.post('/register', (0, validate_1.validate)(registerSchema), auth_controller_1.AuthController.register);
exports.default = router;
