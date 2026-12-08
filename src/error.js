// 사용자에게 그대로 보여 줄 수 있는 오류
export class UserError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
