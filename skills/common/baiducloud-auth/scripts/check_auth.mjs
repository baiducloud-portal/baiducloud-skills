#!/usr/bin/env node
// Read-only checks for the official bce CLI and IAM OAuth login state.
// With --probe it additionally issues one read-only call so a broken signature
// surfaces before the user's real request does.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { spawnSync } from "node:child_process";

const CONFIG_FILE = process.env.BCE_CONFIG_FILE || path.join(os.homedir(), ".bce", "config.json");
const OAUTH_DIR = process.env.BCE_IAM_OAUTH_DIR || path.join(os.homedir(), ".bce", "oauth");

// Signature/auth codes the IAM layer reports for a failed signature. Anything
// outside this set is not an IAM signature problem.
const SIGNATURE_CODES = new Set([
  "IamSignatureInvalid",
  "SignatureDoesNotMatch",
  "InvalidAccessKeyId",
  "InvalidSecurityToken",
  "MissingSecurityToken",
  "RequestExpired",
  "SignatureExpired",
  "InvalidTimestamp",
]);
const EXPIRED_CODES = new Set(["CredentialExpired", "TokenExpired", "ExpiredToken"]);
const PERMISSION_CODES = new Set(["AccessDenied", "Forbidden", "NotAuthorized"]);
// Chinese, user-facing text: one conclusion plus the next action. Never includes
// credentials, signatures or Authorization content.
const HINTS_ACCESS_KEY = "访问密钥（AK）不存在或已被禁用。请重新运行 bce auth login；确需使用 AK/SK 时，先到控制台确认该 AK 已启用。";
const HINTS_SIGNATURE = "SK 与 AK 不匹配，常见于复制不全或带了空格、换行。推荐运行 bce auth login 改用 OAuth 登录；确需 AK/SK 时请重新复制完整的 SK 再录入。";
const HINTS_SECURITY_TOKEN = "临时安全凭证已失效或未随请求发送。请先运行 bce auth refresh，失败再运行 bce auth login。";
const HINTS_TIMESTAMP = "本机时间与标准时间偏差过大，签名已过期。请开启系统日期与时间的自动同步（Linux 可用 timedatectl set-ntp true），然后重试一次。";
const HINTS_HOST = "地域与请求地址不一致。请显式传入 --region 指定资源实际所在地域，不要根据资源名称推断地域。";
const HINTS_MALFORMED = "Authorization 请求头格式异常。请停止手工拼装签名，改用官方 bce CLI；必要时运行 bce upgrade --yes 后重试一次。";
const HINTS = {
  AccessKey: HINTS_ACCESS_KEY,
  Signature: HINTS_SIGNATURE,
  SecurityToken: HINTS_SECURITY_TOKEN,
  Timestamp: HINTS_TIMESTAMP,
  Host: HINTS_HOST,
  Malformed: HINTS_MALFORMED,
  IamSignatureInvalid: "签名校验未通过，具体原因未确定。请运行 node scripts/check_auth.mjs --probe 复核，并带上 requestId 转交云账号管理员或技术支持。",
  SignatureDoesNotMatch: HINTS_SIGNATURE,
  InvalidAccessKeyId: HINTS_ACCESS_KEY,
  InvalidSecurityToken: HINTS_SECURITY_TOKEN,
  MissingSecurityToken: HINTS_SECURITY_TOKEN,
  RequestExpired: HINTS_TIMESTAMP,
  SignatureExpired: HINTS_TIMESTAMP,
  InvalidTimestamp: HINTS_TIMESTAMP,
  // Both take the same login command as the top-level `hint`, so the three
  // never disagree on whether --profile is spelled out.
  login_required: (login) => `尚未完成登录或临时凭证已过期。请运行 ${login} 重新登录。`,
  not_configured: (profileName, login) => `所选 profile ${profileName} 不存在（名称可能拼写有误）。请运行 ${login} 创建并登录，或用 --profile 指定已有的 profile。`,
  unknown: "未能确定失败原因。请带上 requestId 与不含机密的错误码联系云账号管理员或技术支持。",
  permission: "权限不足，重新登录无法解决。请把不含机密的错误信息和 requestId 转交云账号管理员调整 IAM 策略或白名单。",
  network_error: "无法连接百度智能云服务端（网络或 DNS 异常）。请检查网络后重试。",
  unsupported: "当前 bce 版本不支持 bcc 子命令，本次只校验了登录态。请运行 bce upgrade --dry-run 检查版本。",
  credentials_expired: "临时凭证已过期。请运行 bce auth login 重新登录。",
};

// The profile to check: --profile / BCE_PROFILE, else the profile that
// `bce auth status` reports (the current one), else `current` in config.json.
function resolveProfile(binary) {
  const argIndex = process.argv.indexOf("--profile");
  const explicit = argIndex >= 0 ? process.argv[argIndex + 1] : process.env.BCE_PROFILE;
  if (argIndex >= 0 && (!explicit || explicit.startsWith("-"))) {
    throw new Error("--profile requires a profile name");
  }
  if (explicit && explicit.trim()) {
    return explicit.trim();
  }
  if (binary) {
    const proc = spawnSync(binary, ["auth", "status", "--format", "json"], { encoding: "utf-8", timeout: 10000 });
    try {
      const fromStatus = proc.error ? null : JSON.parse(proc.stdout || "").profile;
      if (typeof fromStatus === "string" && fromStatus) {
        return fromStatus;
      }
    } catch {
      // unparseable status output; fall back to the config file
    }
  }
  try {
    const current = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf-8"))?.current;
    if (typeof current === "string" && current) {
      return current;
    }
  } catch {
    // no readable config; fall through to the default name
  }
  return "oauth";
}

function which(bin) {
  const dirs = (process.env.PATH || "").split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const candidate = path.join(dir, bin);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      if (fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // not executable here; keep searching
    }
  }
  return null;
}

function oauthProfileExists(profileName) {
  let data;
  try {
    data = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf-8"));
  } catch {
    return false;
  }
  const profiles = data && typeof data === "object" ? data.profiles : null;
  if (!Array.isArray(profiles)) {
    return false;
  }
  for (const profile of profiles) {
    if (
      profile && typeof profile === "object"
      && profile.name === profileName
      && String(profile.mode ?? "").trim().toLowerCase() === "oauth"
    ) {
      return true;
    }
  }
  return false;
}

function profileConfigured(profileName) {
  try {
    const data = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf-8"));
    const profiles = Array.isArray(data?.profiles) ? data.profiles : [];
    return profiles.some((item) => item?.name === profileName);
  } catch {
    return false;
  }
}

function parseExpiration(value) {
  if (typeof value !== "string" || !value.trim()) {
    return null;
  }
  // A timestamp without a timezone is treated as UTC; append Z so JS does the
  // same instead of interpreting it in local time.
  const text = value.trim();
  const hasTz = /(Z|[+-]\d{2}:?\d{2})$/.test(text);
  const parsed = new Date(hasTz ? text : text + "Z");
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function oauthLoginState(profileName) {
  const state = { logged_in: false, credentials_expired: null, state_readable: true };
  const statePath = path.join(OAUTH_DIR, `${profileName}.json`);
  if (!fs.existsSync(statePath) || !fs.statSync(statePath).isFile()) {
    return state;
  }
  let data;
  try {
    data = JSON.parse(fs.readFileSync(statePath, "utf-8"));
  } catch {
    state.state_readable = false;
    return state;
  }
  const sts = data && typeof data === "object" ? data.sts : null;
  state.logged_in = Boolean(sts && typeof sts === "object" && sts.accessKeyId);
  const expiration = sts && typeof sts === "object" ? sts.expiration : null;
  const expiresAt = parseExpiration(expiration);
  if (expiresAt !== null) {
    state.credentials_expired = expiresAt.getTime() <= Date.now();
  }
  return state;
}

// Only identifier-shaped values are copied out of a response, with the same
// shapes the gateway enforces; anything else (message text, credentials that a
// broken CLI might print) is dropped rather than echoed.
const CODE_RE = /^[A-Za-z][A-Za-z0-9]{2,63}$/;
const REQUEST_ID_RE = /^[A-Za-z0-9][A-Za-z0-9-]{7,63}$/;

// The error code and request id are the only fields taken from a response; no
// message text, header or credential is ever copied into the result.
function readCode(text) {
  let code = null;
  try {
    const data = JSON.parse(text);
    for (const key of ["code", "errorCode", "error_code"]) {
      if (typeof data?.[key] === "string" && data[key]) {
        code = data[key];
        break;
      }
    }
  } catch {
    // not JSON; fall back to the pattern below
  }
  if (code !== null) {
    // A dotted JSON code (e.g. AccessDenied.Forbidden) fails CODE_RE and falls
    // through to the token scan below, which still classifies it by its prefix.
    return CODE_RE.test(code) ? code : null;
  }
  const known = text.match(/[A-Za-z][A-Za-z0-9]{2,63}/g) || [];
  let generic = null;
  for (const token of known) {
    if (SIGNATURE_CODES.has(token) || EXPIRED_CODES.has(token) || PERMISSION_CODES.has(token)) {
      // A specific service code says more than the generic one; keep the
      // generic one only as a fallback so the result does not depend on the
      // order in which they appear.
      if (token === "IamSignatureInvalid") {
        generic = generic ?? token;
      } else {
        return token;
      }
    }
  }
  return generic;
}

function readRequestId(text) {
  let id = null;
  try {
    const data = JSON.parse(text);
    for (const key of ["requestId", "request_id", "requestID"]) {
      if (typeof data?.[key] === "string" && data[key]) {
        id = data[key];
        break;
      }
    }
  } catch {
    // not JSON; fall back to the pattern below
  }
  if (id === null) {
    const matched = text.match(/request[_-]?id["'\s:=]+([A-Za-z0-9-]{4,64})/i);
    id = matched ? matched[1] : null;
  }
  return id !== null && REQUEST_ID_RE.test(id) ? id : null;
}

// Only a generic IamSignatureInvalid is refined, and only on local evidence;
// the bare code is kept when nothing can be concluded.
function refineSignature(code, context) {
  if (code !== "IamSignatureInvalid") {
    return { error_code: code, hint: HINTS[code] ?? HINTS.IamSignatureInvalid };
  }
  if (/authorization/i.test(context.raw) && /(malformed|header|format)/i.test(context.raw)) {
    return { error_code: "IamSignatureInvalid.Malformed", hint: HINTS.Malformed };
  }
  if (context.credentials_expired === true || context.missing_token === true) {
    return { error_code: "IamSignatureInvalid.SecurityToken", hint: HINTS.SecurityToken };
  }
  if (context.profile_mode && context.profile_mode !== "oauth") {
    return { error_code: "IamSignatureInvalid.Signature", hint: HINTS.Signature };
  }
  return { error_code: code, hint: HINTS.IamSignatureInvalid };
}

function classify(text, context) {
  const code = readCode(text);
  if (code && SIGNATURE_CODES.has(code)) {
    return { status: "signature_invalid", ...refineSignature(code, context) };
  }
  if (code && EXPIRED_CODES.has(code)) {
    return { status: "credentials_expired", error_code: code, hint: HINTS.credentials_expired };
  }
  if (code && PERMISSION_CODES.has(code)) {
    return { status: "permission", error_code: code, hint: HINTS.permission };
  }
  if (/(ETIMEDOUT|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|getaddrinfo|network|timeout)/i.test(context.raw)) {
    return { status: "network_error", hint: HINTS.network_error };
  }
  if (/(unknown|unsupported|not supported|invalid command|no such command)/i.test(context.raw)) {
    return { status: "unsupported", hint: HINTS.unsupported };
  }
  return { status: "unknown", error_code: code ?? undefined, hint: HINTS.unknown };
}

// One read-only call through the selected profile. `bcc` is the default target;
// an unknown/unsupported subcommand degrades to `auth status` (login state only).
function runProbe(resolved, profileName, explicitProfile) {
  const region = process.env.BCE_REGION || "bj";
  const base = ["bcc", "ListInstances", "--max-keys", "1", "--region", region, "--output", "json"];
  if (explicitProfile) {
    base.push("--profile", profileName);
  }
  const context = { raw: "", credentials_expired: null, missing_token: false, profile_mode: null };
  try {
    const config = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf-8"));
    const profile = (config?.profiles || []).find((item) => item?.name === profileName);
    context.profile_mode = profile ? String(profile.mode ?? "").trim().toLowerCase() : null;
  } catch {
    // unreadable config; leave the mode unknown
  }
  let state = null;
  try {
    state = JSON.parse(fs.readFileSync(path.join(OAUTH_DIR, `${profileName}.json`), "utf-8"));
  } catch {
    // no OAuth state for this profile
  }
  context.credentials_expired = state ? oauthLoginState(profileName).credentials_expired : null;
  context.missing_token = Boolean(state) && !state?.sts?.sessionToken;

  const first = spawnSync(resolved, base, { encoding: "utf-8", timeout: 10000 });
  context.raw = `${first.stdout || ""}\n${first.stderr || ""}`;
  if (first.error) {
    return { checked: "bcc.ListInstances", region, status: "network_error", hint: HINTS.network_error };
  }
  if (first.status === 0 && !readCode(context.raw)) {
    return { checked: "bcc.ListInstances", region, status: "ok" };
  }
  const probe = { checked: "bcc.ListInstances", region, ...classify(context.raw, context) };
  if (probe.status === "unsupported") {
    const fallback = spawnSync(resolved, ["auth", "status", "--format", "json"], { encoding: "utf-8", timeout: 10000 });
    probe.checked = "auth.status";
    probe.login_state_reported = !fallback.error && (fallback.status === 0);
  }
  probe.request_id = readRequestId(context.raw) ?? undefined;
  return probe;
}

function main() {
  const binary = process.env.BCE_CLI_BIN || "bce";
  const resolved = path.basename(binary) === binary ? which(binary) : binary;
  const available = Boolean(resolved) && fs.existsSync(resolved);
  let profileName;
  try {
    profileName = resolveProfile(available ? resolved : null);
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    return 2;
  }
  const cli = { binary, available };
  const result = {
    cli,
    oauth: { profile: profileName, profile_exists: false },
  };
  if (available) {
    const proc = spawnSync(resolved, ["version"], { encoding: "utf-8", timeout: 10000 });
    if (proc.error) {
      cli.error = String(proc.error.message ?? proc.error);
    } else {
      cli.version_exit_code = proc.status;
      cli.version = (proc.stdout || proc.stderr || "").trim().slice(0, 200);
    }
  }
  const oauth = result.oauth;
  oauth.profile_exists = oauthProfileExists(profileName);
  Object.assign(oauth, oauthLoginState(profileName));
  const wantsProbe = process.argv.includes("--probe");
  // resolveProfile has already validated the --profile value; only the
  // presence of an explicit choice matters here (trimmed the same way).
  const explicitProfile = process.argv.includes("--profile") || Boolean(process.env.BCE_PROFILE?.trim());
  // `bce auth login` targets the current profile. Only an explicit --profile /
  // BCE_PROFILE can make the checked profile differ from it, so only then is
  // the flag spelled out.
  const login = explicitProfile ? `bce auth login --profile ${profileName}` : "bce auth login";
  if (!available) {
    result.hint = "未安装 bce-cli，请从 https://github.com/baidubce/bce-cli 安装。";
  } else if (
    !oauth.profile_exists
    || !oauth.logged_in
    || oauth.credentials_expired === true
  ) {
    result.hint = `请运行 ${login} 完成登录。`;
  }
  if (wantsProbe && available) {
    const configured = profileConfigured(profileName);
    const oauthReady = oauth.profile_exists && oauth.logged_in && oauth.credentials_expired !== true;
    if (!configured) {
      // The probe hint ("profile 不存在") is the more precise conclusion; the
      // generic login hint above would otherwise contradict it.
      delete result.hint;
      result.probe = { status: "not_configured", hint: HINTS.not_configured(profileName, login) };
    } else if (oauth.profile_exists && !oauthReady) {
      result.probe = { status: "credentials_expired", hint: HINTS.login_required(login) };
    } else {
      result.probe = runProbe(resolved, profileName, explicitProfile);
    }
  }
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  if (!available) {
    return 1;
  }
  if (result.probe) {
    if (result.probe.status === "ok" || result.probe.status === "unsupported") {
      return 0;
    }
    return ["signature_invalid", "credentials_expired", "not_configured"].includes(result.probe.status) ? 3 : 1;
  }
  return 0;
}

process.exit(main());
