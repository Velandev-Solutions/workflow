"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.EmailService = void 0;
class EmailService {
    static async sendEmail(to, subject, body) {
        console.log(`[Email Stub] Sending email to ${to}`);
        console.log(`Subject: ${subject}`);
        console.log(`Body: ${body}`);
        return true;
    }
}
exports.EmailService = EmailService;
