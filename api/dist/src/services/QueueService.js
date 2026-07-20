"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.QueueService = void 0;
class QueueService {
    static async addJob(queueName, jobName, data) {
        console.log(`[Queue Stub] Adding job '${jobName}' to queue '${queueName}' with data:`, data);
        return true;
    }
}
exports.QueueService = QueueService;
