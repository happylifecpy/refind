// 共用錯誤型別：模擬服務與 Firebase 服務都用這個，頁面只需判斷 e.code
export class PermissionError extends Error {
  constructor(msg = '權限不足：此操作被安全規則拒絕') {
    super(msg);
    this.code = 'permission-denied';
  }
}
