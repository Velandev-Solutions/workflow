"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.errorHandler = errorHandler;
const zod_1 = require("zod");
function errorHandler(err, req, res, next) {
    console.error(err);
    if (err instanceof zod_1.ZodError) {
        return res.status(400).json({
            error: { code: 'VALIDATION_ERROR', message: 'Invalid input data', field: err.errors[0]?.path.join('.') }
        });
    }
    return res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: err.message || 'Internal Server Error' }
    });
}
