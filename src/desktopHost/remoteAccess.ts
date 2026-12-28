/**
 * Удалённый доступ к веб-версии Harbor Desktop (браузер телефона):
 * устройства, одноразовые коды сопряжения, ограничение попыток подбора,
 * проверка Host/Origin (DNS rebinding / CSRF) и список сетевых адресов.
 *
 * Модуль не зависит от vscode и HTTP-сервера — всё покрывается юнит-тестами.
 * Секреты на диск не пишутся: у устройств хранится только SHA-256 токена.
 */
import * as crypto from "crypto";
import * as fs from "fs";
import * as net from "net";
import * as os from "os";
import * as path from "path";
import { writeJsonFileSync } from "../atomicJsonFile";

/** Алфавит кода без похожих символов (O/0, I/1). */
export const PAIR_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** Длина кода в символах (8 × log2(32) = 40 бит). */
export const PAIR_CODE_LENGTH = 8;
export const DEFAULT_PAIR_CODE_TTL_MS = 10 * 60_000;
export const DEFAULT_DEVICE_IDLE_MS = 30 * 24 * 60 * 60_000;
export const DEVICE_COOKIE_NAME = "harbor_device_token";

/** Предел неудачных попыток ввода кода с одного адреса. */
export const PAIR_MAX_FAILURES = 10;
export const PAIR_FAILURE_WINDOW_MS = 10 * 60_000;
export const PAIR_LOCKOUT_MS = 5 * 60_000;
/** Не больше стольких активных кодов одновременно. */
export const MAX_ACTIVE_PAIR_CODES = 5;

export interface DeviceRecord {
  id: string;
  name: string;
  /** SHA-256 (hex) токена устройства — сам токен на диск не попадает. */
  tokenHash: string;
  createdAt: string;
  lastSeenAt: string;
  ip?: string;
}

export interface PublicDevice {
  id: string;
  name: string;
  createdAt: string;
  lastSeenAt: string;
  ip?: string;
}

interface DevicesFile {
  version: 1;
  devices: DeviceRecord[];
}

function sha256(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

/** Сравнение секретов за постоянное время (длины hex-хешей равны). */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  try {
    return crypto.timingSafeEqual(left, right);
  } catch {
    return false;
  }
}

/** Случайный код сопряжения из неоднозначного алфавита. */
export function generatePairCode(): string {
  let out = "";
  for (let i = 0; i < PAIR_CODE_LENGTH; i++) {
    out += PAIR_CODE_ALPHABET[crypto.randomInt(0, PAIR_CODE_ALPHABET.length)];
  }
  return out;
}

/** Код к каноническому виду: A-Z/2-9 без пробелов и дефисов. */
export function normalizePairCode(raw: string): string {
  return String(raw ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

/** Для показа человеку: ABCD-EFGH. */
export function formatPairCode(code: string): string {
  const normalized = normalizePairCode(code);
  if (normalized.length !== PAIR_CODE_LENGTH) return normalized;
  return `${normalized.slice(0, 4)}-${normalized.slice(4)}`;
}

export function publicDevice(record: DeviceRecord): PublicDevice {
  return {
    id: record.id,
    name: record.name,
    createdAt: record.createdAt,
    lastSeenAt: record.lastSeenAt,
    ...(record.ip ? { ip: record.ip } : {}),
  };
}

/**
 * Хранилище сопряжённых устройств в `<dataDir>/remote-devices.json`.
 * Токены выдаются один раз, на диске лежат только их хеши.
 */
export class DeviceStore {
  private readonly filePath: string;
  private readonly idleTtlMs: number;
  private readonly now: () => number;
  private readonly touchIntervalMs: number;

  constructor(
    filePath: string,
    options: { idleTtlMs?: number; now?: () => number; touchIntervalMs?: number } = {},
  ) {
    this.filePath = filePath;
    this.idleTtlMs = options.idleTtlMs ?? DEFAULT_DEVICE_IDLE_MS;
    this.now = options.now ?? (() => Date.now());
    this.touchIntervalMs = options.touchIntervalMs ?? 60_000;
  }

  private load(): DeviceRecord[] {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, "utf8")) as DevicesFile;
      if (parsed && Array.isArray(parsed.devices)) {
        return parsed.devices.filter(
          (item) =>
            item &&
            typeof item.id === "string" &&
            typeof item.name === "string" &&
            typeof item.tokenHash === "string",
        );
      }
    } catch {
      /* файла ещё нет или он повреждён — начинаем с пустого списка */
    }
    return [];
  }

  private save(devices: DeviceRecord[]): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const payload: DevicesFile = { version: 1, devices };
    writeJsonFileSync(this.filePath, payload, { mode: 0o600 });
  }

  /** Удаляет устройства, давно не выходившие на связь. */
  private pruneIdle(devices: DeviceRecord[]): { devices: DeviceRecord[]; changed: boolean } {
    const now = this.now();
    const kept = devices.filter((device) => {
      const seen = Date.parse(device.lastSeenAt || device.createdAt);
      if (!Number.isFinite(seen)) return true;
      return now - seen <= this.idleTtlMs;
    });
    return { devices: kept, changed: kept.length !== devices.length };
  }

  list(): PublicDevice[] {
    const loaded = this.load();
    const { devices, changed } = this.pruneIdle(loaded);
    if (changed) {
      try {
        this.save(devices);
      } catch {
        /* не критично для чтения */
      }
    }
    return devices.map(publicDevice);
  }

  /** Заводит устройство и возвращает его токен (единственный раз). */
  create(name: string, ip?: string): { device: PublicDevice; token: string } {
    const devices = this.load();
    const { devices: active } = this.pruneIdle(devices);
    const token = crypto.randomBytes(32).toString("base64url");
    let id = "";
    do {
      id = crypto.randomBytes(4).toString("hex");
    } while (active.some((device) => device.id === id));
    const now = new Date(this.now()).toISOString();
    const cleanName = String(name ?? "").trim().slice(0, 64) || "Устройство";
    const record: DeviceRecord = {
      id,
      name: cleanName,
      tokenHash: sha256(token),
      createdAt: now,
      lastSeenAt: now,
      ...(ip ? { ip } : {}),
    };
    active.push(record);
    this.save(active);
    return { device: publicDevice(record), token };
  }

  /** Ищет устройство по токену; попутно обновляет lastSeenAt (не чаще раза в минуту). */
  findByToken(token: string): DeviceRecord | null {
    if (!token) return null;
    const hash = sha256(token);
    const devices = this.load();
    const { devices: active, changed } = this.pruneIdle(devices);
    let touched = changed;
    let found: DeviceRecord | null = null;
    const now = this.now();
    for (const device of active) {
      if (safeEqual(device.tokenHash, hash)) {
        const lastSeen = Date.parse(device.lastSeenAt || device.createdAt);
        if (!Number.isFinite(lastSeen) || now - lastSeen >= this.touchIntervalMs) {
          device.lastSeenAt = new Date(now).toISOString();
          touched = true;
        }
        found = device;
        break;
      }
    }
    if (touched) {
      try {
        this.save(active);
      } catch {
        /* запись не удалась — авторизация всё равно состоялась */
      }
    }
    return found ? { ...found } : null;
  }

  revoke(id: string): boolean {
    const devices = this.load();
    const kept = devices.filter((device) => device.id !== id);
    if (kept.length === devices.length) return false;
    this.save(kept);
    return true;
  }
}

interface AttemptEntry {
  count: number;
  windowStart: number;
  blockedUntil: number;
}

/** Ограничитель перебора кода сопряжения по адресу клиента. */
export class AttemptLimiter {
  private readonly entries = new Map<string, AttemptEntry>();

  constructor(
    private readonly maxFailures = PAIR_MAX_FAILURES,
    private readonly windowMs = PAIR_FAILURE_WINDOW_MS,
    private readonly lockoutMs = PAIR_LOCKOUT_MS,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** До какого времени адрес заблокирован (ms epoch), либо null. */
  blockedUntil(key: string): number | null {
    const entry = this.entries.get(key);
    if (!entry) return null;
    const now = this.now();
    if (entry.blockedUntil > now) return entry.blockedUntil;
    if (entry.blockedUntil && entry.blockedUntil <= now) {
      // блокировка истекла — начинаем с чистого окна
      this.entries.delete(key);
      return null;
    }
    if (now - entry.windowStart > this.windowMs) {
      this.entries.delete(key);
      return null;
    }
    return null;
  }

  fail(key: string): void {
    const now = this.now();
    const entry = this.entries.get(key);
    if (!entry || now - entry.windowStart > this.windowMs) {
      this.entries.set(key, { count: 1, windowStart: now, blockedUntil: 0 });
    } else {
      entry.count += 1;
      if (entry.count >= this.maxFailures) {
        entry.blockedUntil = now + this.lockoutMs;
        entry.count = 0;
        entry.windowStart = now;
      }
    }
    // не даём карте расти бесконечно
    if (this.entries.size > 1024) {
      for (const [candidate, value] of this.entries) {
        const stale =
          value.blockedUntil <= now && now - value.windowStart > this.windowMs;
        if (stale) this.entries.delete(candidate);
      }
    }
  }

  reset(key: string): void {
    this.entries.delete(key);
  }
}

/** Имя хоста к каноническому виду: без скобок IPv6, порта и хвостовой точки. */
export function normalizeHost(value: string): string {
  let host = String(value ?? "").trim().toLowerCase();
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    if (end >= 0) host = host.slice(1, end);
  }
  while (host.endsWith(".")) host = host.slice(0, -1);
  return host;
}

/** Имя хоста из заголовка Host (без порта, IPv6 в скобках разворачивается). */
export function hostWithoutPort(hostHeader: string): string {
  let value = String(hostHeader ?? "").trim().toLowerCase();
  if (value.startsWith("[")) {
    const end = value.indexOf("]");
    return end >= 0 ? normalizeHost(value.slice(1, end)) : normalizeHost(value);
  }
  const colon = value.indexOf(":");
  if (colon >= 0 && value.indexOf(":", colon + 1) < 0) {
    value = value.slice(0, colon);
  }
  return normalizeHost(value);
}

/** Является ли адрес клиента локальной петлёй (127/8, ::1, ::ffff:127.*). */
export function isLoopbackAddress(address: string | undefined | null): boolean {
  if (!address) return false;
  let value = String(address).toLowerCase();
  if (value.startsWith("::ffff:")) value = value.slice("::ffff:".length);
  if (value === "::1") return true;
  if (net.isIP(value) === 4) return value.startsWith("127.");
  return value === "localhost";
}

/** Имя хоста указывает на саму машину (localhost, петлевой IP, имя хоста ОС). */
export function isLocalHostName(host: string, serverHostname = os.hostname()): boolean {
  const value = host.toLowerCase();
  if (value === "localhost" || value.endsWith(".localhost")) return true;
  if (isLoopbackAddress(value)) return true;
  const hostname = serverHostname.toLowerCase();
  if (hostname && (value === hostname || value === `${hostname}.local`)) return true;
  return false;
}

function matchesAllowedHost(host: string, allowedHosts: string[] | undefined): boolean {
  if (!allowedHosts || allowedHosts.length === 0) return false;
  for (const raw of allowedHosts) {
    const entry = String(raw ?? "").trim().toLowerCase();
    if (!entry) continue;
    if (entry === host) return true;
    if (entry.startsWith("*.")) {
      const suffix = entry.slice(1); // ".example.com"
      if (host.endsWith(suffix) && host.length > suffix.length) return true;
    } else if (entry.startsWith(".")) {
      if (host.endsWith(entry) && host.length > entry.length) return true;
    }
  }
  return false;
}

export interface HostValidationOptions {
  allowedHosts?: string[];
  serverHostname?: string;
}

/**
 * Проверка заголовка Host: защита от DNS rebinding. Разрешены localhost/имя
 * машины, любые IP-литералы (домен злоумышленника в Host не пройдёт) и явно
 * перечисленные имена (туннель, домен в локальной сети).
 */
export function isAllowedRequestHost(
  hostHeader: string,
  options: HostValidationOptions = {},
): boolean {
  const host = hostWithoutPort(hostHeader);
  if (!host) return false;
  if (isLocalHostName(host, options.serverHostname)) return true;
  if (net.isIP(host) !== 0) return true;
  return matchesAllowedHost(host, options.allowedHosts);
}

/**
 * Проверка Origin для изменяющих запросов (CSRF).
 *
 * Разрешён Origin, чей хост совпадает с Host запроса, либо является
 * допустимым хостом (localhost/имя машины/IP-литерал/явный --allow-host).
 * За прокси и туннелями Host нередко переписывается на localhost, пока
 * браузер остаётся на публичном имени туннеля — поэтому одного совпадения
 * с Host недостаточно. Запросы без Origin (curl, тесты, нативные клиенты)
 * допускаются — авторизация всё равно по токену.
 */
export function isAllowedOrigin(
  origin: string | undefined,
  hostHeader: string | undefined,
  options: HostValidationOptions = {},
): boolean {
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const originHost = normalizeHost(parsed.hostname);
    if (!originHost) return false;
    if (hostHeader && originHost === hostWithoutPort(hostHeader)) return true;
    return isAllowedRequestHost(originHost, options);
  } catch {
    return false;
  }
}

interface LanInterfaceEntry {
  address: string;
  family: string | number;
  internal: boolean;
}

/** Виртуальные/VPN-интерфейсы — оставляем в конце списка, не в QR по умолчанию. */
const VIRTUAL_INTERFACE_RE = /^(utun|tun\d|tap|awdl|llw|bridge|vmnet|vboxnet|docker|veth|br-|zt|tailscale|wg)/i;

function lanAddressScore(name: string, address: string): number {
  let score = VIRTUAL_INTERFACE_RE.test(name) ? 100 : 0;
  const parts = address.split(".").map((part) => Number(part));
  if (parts[0] === 169 && parts[1] === 254) return 1000; // link-local — отбрасываем
  if (parts[0] === 198 && (parts[1] === 18 || parts[1] === 19)) score += 50;
  if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) score += 50;
  if (parts[0] === 192 && parts[1] === 168) score += 0;
  else if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) score += 1;
  else if (parts[0] === 10) score += 2;
  else score += 5;
  return score;
}

/**
 * Отбирает IPv4-адреса машины для доступа с телефона: без петли и link-local,
 * физический Wi‑Fi/Ethernet (192.168.* / 172.16–31 / 10.*) впереди виртуальных
 * и VPN-интерфейсов. Чистая функция — принимает таблицу интерфейсов.
 */
export function selectLanAddresses(
  interfaces: Record<string, LanInterfaceEntry[] | undefined>,
): string[] {
  const candidates: Array<{ address: string; score: number; order: number }> = [];
  let order = 0;
  for (const name of Object.keys(interfaces)) {
    for (const info of interfaces[name] ?? []) {
      order++;
      const family = String(info.family);
      if ((family !== "IPv4" && family !== "4") || info.internal) continue;
      const score = lanAddressScore(name, info.address);
      if (score >= 1000) continue;
      candidates.push({ address: info.address, score, order });
    }
  }
  candidates.sort((a, b) => a.score - b.score || a.order - b.order);
  return candidates.map((item) => item.address);
}

/** IPv4-адреса машины в локальных сетях (доступ с телефона), лучший первым. */
export function lanAddresses(): string[] {
  return selectLanAddresses(os.networkInterfaces() as Record<string, LanInterfaceEntry[] | undefined>);
}

export function isWildcardHost(host: string): boolean {
  const value = String(host ?? "").trim().toLowerCase();
  return value === "" || value === "0.0.0.0" || value === "::" || value === "[::]";
}

/**
 * Базовые адреса страницы сопряжения, доступные с телефона:
 * для 0.0.0.0/:: — все локальные IPv4; для конкретного адреса — он сам;
 * для localhost — пусто (снаружи недоступно, нужен туннель/--host).
 */
export function remotePairUrls(options: {
  scheme: "http" | "https";
  port: number;
  host: string;
  addresses?: string[];
}): string[] {
  const host = String(options.host ?? "").trim();
  let hosts: string[] = [];
  if (isWildcardHost(host)) {
    hosts = options.addresses ?? lanAddresses();
  } else if (net.isIP(hostWithoutPort(host)) !== 0 || host) {
    if (!isLocalHostName(hostWithoutPort(host))) hosts = [host];
  }
  const unique = [...new Set(hosts)];
  return unique.map((item) => {
    const authority = item.includes(":") && !item.startsWith("[") ? `[${item}]` : item;
    return `${options.scheme}://${authority}:${options.port}/pair`;
  });
}
