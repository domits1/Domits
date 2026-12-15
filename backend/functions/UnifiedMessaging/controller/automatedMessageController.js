import MessageService from "../business/messageService.js";

export default class AutomatedMessageController {
  constructor(messageService = new MessageService()) {
    this.messageService = messageService;
  }

  async send(event) {
    return this.messageService.sendAutomatedDomitsMessage(event?.detail || {});
  }

  async sendTaskCompletion(event) {
    return this.messageService.sendTaskCompletionMessage(event?.detail || {});
  }
}
