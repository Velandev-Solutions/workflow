export class QueueService {
  static async addJob(queueName: string, jobName: string, data: any) {
    console.log(`[Queue Stub] Adding job '${jobName}' to queue '${queueName}' with data:`, data);
    return true;
  }
}
