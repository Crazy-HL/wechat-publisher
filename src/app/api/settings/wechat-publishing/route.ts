import { NextResponse } from "next/server";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { createRuntimePaths } from "@/modules/runtime/paths";
import { guardMutationRequest } from "@/modules/security/mutation-request";
import { createMachineSettingsService } from "@/modules/settings/bootstrap";
import { wechatPublishingSaveSchema } from "@/modules/settings/schemas";

async function createWechatPublishingSettingsService() {
  const { database } = await createServerAuthContext();
  return createMachineSettingsService(
    database,
    createRuntimePaths().machineKeyPath,
  );
}

function publicSettings(settings: Awaited<ReturnType<Awaited<ReturnType<typeof createWechatPublishingSettingsService>>["getWechatPublishing"]>>) {
  return settings
    ? {
        appId: settings.appId,
        hasAppSecret: settings.hasAppSecret,
      }
    : null;
}

export async function GET() {
  try {
    const service = await createWechatPublishingSettingsService();
    const settings = await service.getWechatPublishing();
    return NextResponse.json({ settings: publicSettings(settings) });
  } catch {
    return NextResponse.json(
      { error: "Unable to load WeChat publishing settings" },
      { status: 500 },
    );
  }
}

export async function PUT(request: Request) {
  const rejection = guardMutationRequest(request, { body: "json" });
  if (rejection) {
    return rejection;
  }

  try {
    const input = wechatPublishingSaveSchema.parse(await request.json());
    const service = await createWechatPublishingSettingsService();
    const settings = await service.saveWechatPublishing(input);
    return NextResponse.json({ settings });
  } catch {
    return NextResponse.json(
      { error: "Unable to save WeChat publishing settings" },
      { status: 400 },
    );
  }
}
