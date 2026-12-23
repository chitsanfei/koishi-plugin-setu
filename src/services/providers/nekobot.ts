import { ApiProvider, SetuOptions, LoliconResponse } from "../../types/api";
import { Context } from "koishi";
import { DEFAULT_REQUEST_TIMEOUT } from "../../types/config";
import { normalizeImageUrl } from "../../utils/validation";

export class NekobotProvider implements ApiProvider {
  public readonly name = "nekobot";
  private readonly timeout: number;

  constructor(
    private apiUrl: string,
    private defaultTag: string,
    private ctx: Context,
    timeout: number = DEFAULT_REQUEST_TIMEOUT,
  ) {
    this.timeout =
      Number.isFinite(timeout) && timeout > 0
        ? timeout
        : DEFAULT_REQUEST_TIMEOUT;
  }

  async getSetu(options: SetuOptions): Promise<LoliconResponse> {
    // Nekobot API 只支持 -t 参数，支持多标签（空格分隔）
    const tags =
      options.tags && options.tags.length > 0
        ? options.tags.join(" ")
        : this.defaultTag;

    const apiUrl = `${this.apiUrl}?type=${encodeURIComponent(tags)}`;

    try {
      const data = await this.ctx.http.get(apiUrl, { timeout: this.timeout });

      // Nekobot API 返回的数据结构：{ success: true, message: 'https://...' }
      if (
        !data ||
        typeof data !== "object" ||
        data.success !== true ||
        typeof data.message !== "string" ||
        !data.message.trim()
      ) {
        return {
          error: "获取图片失败：API 返回数据异常",
          data: [],
        };
      }

      const imageUrl = normalizeImageUrl(data.message);
      if (!imageUrl) {
        return {
          error: "获取图片失败：API 返回的图片地址无效",
          data: [],
        };
      }

      return {
        data: [
          {
            pid: 0,
            p: 0,
            uid: 0,
            title: "",
            author: "",
            url: imageUrl,
            r18: false,
            width: 0,
            height: 0,
            tags: [tags],
            ext: "jpg",
            aiType: 0,
            uploadDate: 0,
            urls: {
              original: imageUrl,
              regular: imageUrl,
              small: imageUrl,
              thumb: imageUrl,
              mini: imageUrl,
            },
          },
        ],
      };
    } catch (error) {
      if ((error as any)?.code === "ETIMEDOUT") {
        return {
          error: `请求超时（${this.timeout}ms）`,
          data: [],
        };
      }
      return {
        error: error instanceof Error ? error.message : "未知错误",
        data: [],
      };
    }
  }
}
