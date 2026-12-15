import type { PluginServerContext } from "@getpaseo/plugin/server";
import { z } from "zod";
import { discover, fetchReport } from "./server/codebuddy";

const input = z.object({ path: z.string(), accountKey: z.string() }).strict();

export default function contribute(server: PluginServerContext) {
  server.registerUsageSource({
    id: "codebuddy-usage",
    label: "CodeBuddy",
    icon: "assets/icon.svg",
    input,
    refresh: "manual",
    discover,
    fetch: async (value) => fetchReport(input.parse(value)),
  });
  return () => {};
}
