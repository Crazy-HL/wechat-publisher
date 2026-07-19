import { createServerAuthContext } from "@/modules/auth/server-context";
import { join } from "node:path";
import { createRuntimePaths } from "@/modules/runtime/paths";
import { createMachineSettingsService } from "@/modules/settings/bootstrap";
import { imageProviderSettingsSchema, textProviderSettingsSchema } from "@/modules/settings/schemas";
import {
  createLocalCoverPathResolver,
  createLocalCoverStorage,
  createOpenAICompatibleCoverGenerator,
  createOpenAICompatibleDraftGenerator,
  createWorkflowDraftService,
} from "@/modules/workflows/drafts";

const textNamespace = "ai.text";
const imageNamespace = "ai.image";
const settingsKey = "settings";
const apiKey = "apiKey";

export async function createApplicationWorkflowDraftService() {
  const { database } = await createServerAuthContext();
  const paths = createRuntimePaths();
  const settingsService = await createMachineSettingsService(
    database,
    paths.machineKeyPath,
  );
  const [settings, secret, wechatPublishing] = await Promise.all([
    settingsService.getJson<unknown>(textNamespace, settingsKey),
    settingsService.getSecret(textNamespace, apiKey),
    settingsService.getWechatPublishing().catch(() => null),
  ]);
  if (!settings || !secret) {
    throw new Error("Text provider settings are required");
  }

  const textProvider = textProviderSettingsSchema.parse({
    ...settings,
    apiKey: secret,
  });
  return createWorkflowDraftService(
    database,
    createOpenAICompatibleDraftGenerator(textProvider),
    undefined,
    {
      publishMethod: wechatPublishing?.publishMethod ?? "browser",
      resolveCoverPath: createLocalCoverPathResolver({
        directory: join(paths.dataDirectory, "covers"),
      }),
    },
  );
}

const unavailableDraftGenerator = {
  async generate() {
    throw new Error("Text provider settings are required");
  },
};

export async function createApplicationWorkflowCoverService() {
  const { database } = await createServerAuthContext();
  const paths = createRuntimePaths();
  const settingsService = await createMachineSettingsService(
    database,
    paths.machineKeyPath,
  );
  const [settings, secret] = await Promise.all([
    settingsService.getJson<unknown>(imageNamespace, settingsKey),
    settingsService.getSecret(imageNamespace, apiKey),
  ]);
  if (!settings || !secret) {
    throw new Error("Image provider settings are required");
  }

  const imageProvider = imageProviderSettingsSchema.parse({
    ...settings,
    apiKey: secret,
  });
  return createWorkflowDraftService(
    database,
    unavailableDraftGenerator,
    createOpenAICompatibleCoverGenerator(
      imageProvider,
      createLocalCoverStorage({ directory: join(paths.dataDirectory, "covers") }),
    ),
    {
      resolveCoverPath: createLocalCoverPathResolver({
        directory: join(paths.dataDirectory, "covers"),
      }),
    },
  );
}
