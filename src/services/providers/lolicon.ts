import { ApiProvider, SetuOptions, LoliconResponse } from "../../types/api";
import { Context } from "koishi";
import { DEFAULT_REQUEST_TIMEOUT } from "../../types/config";

export class LoliconProvider implements ApiProvider {
  public readonly name = "lolicon";
  private readonly timeout: number;

  constructor(
    private apiUrl: string,
    private allowR18: boolean,
    private ctx: Context,
    timeout: number = DEFAULT_REQUEST_TIMEOUT,
  ) {
    this.timeout =
      Number.isFinite(timeout) && timeout > 0
        ? timeout
        : DEFAULT_REQUEST_TIMEOUT;
  }

  async getSetu(options: SetuOptions): Promise<LoliconResponse> {
    // 检查 R18 请求是否被允许
    if (options.r18 && options.r18 > 0 && !this.allowR18) {
      return {
        error: "未开启 R18 内容功能，无法获取限制级色图",
        data: [],
      };
    }

    try {
      const response = await this.ctx.http.post(
        this.apiUrl,
        {
          r18: options.r18 || 0,
          num: options.num || 1,
          size: options.size || "regular",
          proxy: options.proxy,
          author: options.author,
          excludeAI: options.excludeAI,
        },
        { timeout: this.timeout },
      );

      return response;
    } catch (error) {
      if ((error as any)?.code === "ETIMEDOUT") {
        throw new Error(`请求超时（${this.timeout}ms）`);
      }
      throw new Error(
        `HTTP error! ${error instanceof Error ? error.message : "Unknown error"}`,
      );
    }
  }
}
