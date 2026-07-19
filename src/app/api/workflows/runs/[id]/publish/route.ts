import { NextResponse } from "next/server";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { createRuntimePaths } from "@/modules/runtime/paths";
import { guardMutationRequest } from "@/modules/security/mutation-request";
import { createMachineSettingsService } from "@/modules/settings/bootstrap";
import { createBaoyuWechatPublisher, createWorkflowPublishService, WorkflowPublishError } from "@/modules/workflows/publishing";

async function createApplicationWorkflowPublishService() {
  const { database } = await createServerAuthContext();
  const settingsService = await createMachineSettingsService(
    database,
    createRuntimePaths().machineKeyPath,
  );
  const settings = await settingsService.getWechatPublishing().catch(() => null);
  const appId = settings?.appId || process.env.WECHAT_APP_ID;
  const appSecret = settings?.appSecret || process.env.WECHAT_APP_SECRET;
  const publisherEnvironment = appId && appSecret
    ? { WECHAT_APP_ID: appId, WECHAT_APP_SECRET: appSecret }
    : {};
  return createWorkflowPublishService(
    database,
    createBaoyuWechatPublisher(undefined, publisherEnvironment),
    { publishMethod: settings?.publishMethod ?? "browser" },
  );
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const rejection = guardMutationRequest(request, { body: "none" });
  if (rejection) {
    return rejection;
  }

  try {
    const { id } = await context.params;
    const run = await (await createApplicationWorkflowPublishService()).publishRun(id);
    return NextResponse.json({ run });
  } catch (error) {
    if (error instanceof WorkflowPublishError) {
      return NextResponse.json(
        { error: `发布失败：${error.message}`, run: error.run },
        { status: 400 },
      );
    }
    return NextResponse.json(
      { error: "Unable to publish workflow run" },
      { status: 400 },
    );
  }
}
