import { describe, expect, it } from "vitest";
import {
  imageProviderSettingsSchema,
  textProviderSettingsSchema,
} from "@/modules/settings/schemas";

const textSettings = {
  apiKey: "secret",
  model: "text-model",
  timeoutMs: 5000,
};

const imageSettings = {
  apiKey: "secret",
  model: "image-model",
  timeoutMs: 5000,
};

describe("provider base URL schemas", () => {
  it.each([
    "https://provider.example/v1",
    "http://127.0.0.1:11434/v1",
    "http://localhost:8080/openai/v1/",
    "http://192.168.1.25:9000/gateway/openai",
    "http://[::1]:11434/v1",
  ])("accepts explicit HTTP(S) provider URLs including private and loopback hosts: %s", (baseUrl) => {
    expect(
      textProviderSettingsSchema.safeParse({ ...textSettings, baseUrl }).success,
    ).toBe(true);
    expect(
      imageProviderSettingsSchema.safeParse({ ...imageSettings, baseUrl }).success,
    ).toBe(true);
  });

  it.each([
    "ftp://provider.example/v1",
    "file:///tmp/provider",
    "data:application/json,{}",
    "mailto:provider@example.test",
  ])("rejects provider URL protocol boundaries: %s", (baseUrl) => {
    expect(
      textProviderSettingsSchema.safeParse({ ...textSettings, baseUrl }).success,
    ).toBe(false);
  });

  it.each([
    "https://user:password@provider.example/v1",
    "https://@provider.example/v1",
    "https://provider.example/v1?tenant=ambiguous",
    "https://provider.example/v1?",
    "https://provider.example/v1#fragment",
    "https://provider.example/v1#",
  ])("rejects provider URLs with credentials, queries, or fragments: %s", (baseUrl) => {
    expect(
      textProviderSettingsSchema.safeParse({ ...textSettings, baseUrl }).success,
    ).toBe(false);
    expect(
      imageProviderSettingsSchema.safeParse({ ...imageSettings, baseUrl }).success,
    ).toBe(false);
  });
});
