// Workers 构建专用 stub：pg 体积大且依赖 Node 运行时，
// 打进 Worker 包会拖垮脚本启动。数据迁移的 PostgreSQL 直连在 Workers 上降级不可用，
// 请用 Docker 版执行迁移。Node/Docker 构建不走 wrangler alias，不受影响。
class UnavailableClient {
  constructor() {
    throw new Error("Workers 版不支持 PostgreSQL 直连迁移，请使用 Docker 版执行数据迁移");
  }
}
export const Client = UnavailableClient;
export const Pool = UnavailableClient;
export default { Client, Pool };
