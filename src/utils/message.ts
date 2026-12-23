import { Dict, h, Session } from "koishi";
import { SetuData } from "../types/api";
import { normalizeImageUrl } from "./validation";

export function createFigureMessage(
  session: Session,
  setuData: SetuData[],
  size: string,
): any {
  const attrs: Dict<any, string> = {
    userId: session.userId,
    nickname: session.author?.nickname || session.username,
  };

  const result = h("figure");

  for (const data of setuData) {
    const url = normalizeImageUrl(data?.urls?.[size]);
    if (!url) continue;
    result.children.push(h("message", attrs, String(data.pid)));
    result.children.push(h("image", { url }));
  }

  return result;
}

export function createImageMessage(setuData: SetuData[], size: string) {
  return setuData
    .map((data) => normalizeImageUrl(data?.urls?.[size]))
    .filter((url): url is string => Boolean(url))
    .map((url) => h("image", { url }));
}

export function formatSetuInfo(data: SetuData): string {
  return `标题: ${data.title}\n作者: ${data.author}\nPID: ${data.pid}\n标签: ${data.tags.join(", ")}`;
}
