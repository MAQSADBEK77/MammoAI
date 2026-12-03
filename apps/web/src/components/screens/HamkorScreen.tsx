"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Dialog, DialogTitle, DialogContent, Switch, Avatar } from "@mui/material";
import {
  BarChartOutlined,
  NotificationsActiveOutlined,
  ChatBubbleOutlineOutlined,
  ContentCopyOutlined,
  Circle,
} from "@mui/icons-material";
import type { PartnerShareSettings, PartnerStatusResponse } from "@mammoai/shared";
import { ApiError, MOOD_EMOJI, formatDateDisplay } from "@mammoai/shared";
import { useI18n } from "@/lib/i18n";
import { useConfirm } from "@/lib/confirm";
import { api } from "@/lib/api";
import { Button, Card, LoadingSpinner, ErrorState, ScreenHeader, Badge, Toast } from "@/components/ui";
import { Emoji } from "@/components/Emoji";
import { RegisterGate } from "@/components/RegisterGate";
import { PartnerChatDialog } from "./PartnerChatDialog";
import { getTelegramWebApp, isTelegramContext } from "@/lib/telegram";

/**
 * "Hamkor" bo'limi — Figma referens (https://www.figma.com/make/M7nwCcQDmwjZsaadesxS88)
 * "Partner Tab": kod orqali ulanish, ulashish sozlamalari, hamkor ma'lumotlari.
 * To'liq backend bilan ishlaydi — apps/web/src/server/repo.ts#getPartnerStatus va h.k.
 */
export function HamkorScreen() {
  const { dict } = useI18n();
  const confirm = useConfirm();
  const [status, setStatus] = useState<PartnerStatusResponse | null>(null);
  const [connectOpen, setConnectOpen] = useState(false);
  const [codeInput, setCodeInput] = useState("");
  const searchParams = useSearchParams();
  /** PARTNER-LINK-01: taklif havolasi `?kod=` bilan keladi — kodni qo'lda
   *  ko'chirish bosqichi butunlay yo'qoladi. */
  const invitedCode = (searchParams.get("kod") ?? "").trim().toUpperCase();
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [flash, setFlash] = useState<{ message: string; tone: "info" | "error" } | null>(null);
  const [saving, setSaving] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  // UX-02: ilgari api.partner.status() muvaffaqiyatsiz bo'lsa `status` HECH
  // QACHON to'lmasdi — ekran CHEKSIZ "yuklanmoqda" holatida qolib ketardi.
  const [loadError, setLoadError] = useState(false);

  const loadStatus = useCallback(() => {
    setLoadError(false);
    api.partner.status().then(setStatus).catch(() => setLoadError(true));
  }, []);

  useEffect(() => {
    const timeout = setTimeout(loadStatus, 0);
    return () => clearTimeout(timeout);
  }, [loadStatus]);

  useEffect(() => {
    // Havoladan kelgan kod — maydonga qo'yiladi va oyna ochiladi, ya'ni
    // hamkorga faqat bitta tugma bosish qoladi.
    if (!invitedCode || status?.linked) return;
    const timeout = setTimeout(() => {
      setCodeInput(invitedCode);
      setConnectOpen(true);
    }, 0);
    return () => clearTimeout(timeout);
  }, [invitedCode, status?.linked]);


  if (loadError) {
    return <ErrorState message={dict.common.errorGeneric} retry={{ label: dict.common.retryButton, onClick: loadStatus }} />;
  }
  if (!status) return <LoadingSpinner label={dict.common.loading} />;

  // TOAST-01 (profil bilan bir xil): xato va tasdiq farqlanadi, xato
  // uzoqroq turadi va ekranning ko'rinadigan joyida chiqadi — ilgari u
  // uzun sahifaning eng pastida, kulrang rangda edi.
  function flashMessage(text: string, tone: "info" | "error" = "info") {
    setFlash({ message: text, tone });
    setTimeout(() => setFlash(null), tone === "error" ? 5000 : 2000);
  }

  async function openConnectModal() {
    setConnectError(null);
    setConnectOpen(true);
    if (status!.myInviteCode) return;
    // PARTNER-01: ilgari bu chaqiruvda try/catch YO'Q edi — so'rov
    // muvaffaqiyatsiz bo'lsa oyna KODSIZ ochilib qolardi va ayol nima
    // bo'lganini bilmasdi (konsolda tutilmagan xato).
    try {
      setStatus(await api.partner.generateCode());
    } catch {
      setConnectError(dict.common.errorGeneric);
    }
  }

  async function submitCode() {
    setConnecting(true);
    setConnectError(null);
    try {
      const res = await api.partner.connect(codeInput);
      setStatus(res);
      setConnectOpen(false);
      setCodeInput("");
    } catch (err) {
      // PARTNER-01: ilgari HAR QANDAY nosozlik "kod noto'g'ri" deb
      // ko'rsatilardi — server yiqilganda ham ayolga uning kodi xato
      // deyilardi va u to'g'ri kodni qayta-qayta kiritib ovora bo'lardi.
      // 4xx — haqiqatan kod muammosi; qolgani — bizning tarafimizda.
      const isCodeProblem = err instanceof ApiError && err.status >= 400 && err.status < 500;
      setConnectError(isCodeProblem ? dict.partner.invalidCode : dict.common.errorGeneric);
    } finally {
      setConnecting(false);
    }
  }

  async function toggleShare(key: keyof PartnerShareSettings) {
    if (!status!.mySharing || saving) return;
    setSaving(true);
    try {
      const next = { ...status!.mySharing, [key]: !status!.mySharing[key] };
      setStatus(await api.partner.updateSettings(next));
    } catch {
      // UX-02: ilgari catch YO'Q edi — so'rov muvaffaqiyatsiz bo'lsa
      // Switch ko'rinishda o'zgarmagandek qolardi (chunki state yangilanmadi),
      // lekin foydalanuvchiga NIMA uchun hech narsa saqlanmagani aytilmasdi.
      flashMessage(dict.common.errorGeneric, "error");
    } finally {
      setSaving(false);
    }
  }

  async function disconnect() {
    if (disconnecting || !(await confirm({ message: dict.partner.disconnectConfirm, destructive: true }))) return;
    setDisconnecting(true);
    // FIX-UX-10: ilgari try/catch yo'q edi va tugma so'rov davomida
    // o'chirilmasdi — xato bo'lganda foydalanuvchi hamkor hali ham ulangan
    // deb ko'rardi va tugmani qayta-qayta bosib dublikat so'rov yuborishi
    // mumkin edi.
    try {
      setStatus(await api.partner.disconnect());
    } catch {
      flashMessage(dict.common.errorGeneric, "error");
    } finally {
      setDisconnecting(false);
    }
  }

  /**
   * PARTNER-LINK-01 — taklifni HAVOLA qilib ulashish.
   *
   * Ilgari bu yerda faqat 6 belgili kod turardi: ayol uni ko'chirib,
   * o'zi tushuntirishi kerak edi, hamkor esa ilovani mustaqil topib,
   * o'rnatib, onboardingdan o'tib, kodni kiritishi kerak edi.
   *
   * O'lchandi (production, 2026-10-08): 19 ayol kod yaratgan, atigi 4 ta
   * ulanish urinishi bo'lgan va 1 tasi ishlagan. Ya'ni zanjir kodni
   * ulashish bosqichida uzilardi.
   *
   * Endi havola yuboriladi: hamkor bosadi -> Mini App ochiladi -> kod
   * allaqachon kiritilgan bo'ladi.
   */
  async function shareInvite() {
    // Kod hali yo'q bo'lsa — avval yaratamiz. Ilgari ulashish uchun
    // ayol avval "Ulanish" oynasini ochishi kerak edi, ya'ni asosiy
    // harakat bitta ortiqcha bosish ortida turardi.
    let current = status?.myInviteCode ?? null;
    if (!current) {
      try {
        const res = await api.partner.generateCode();
        setStatus(res);
        current = res.myInviteCode ?? null;
      } catch {
        flashMessage(dict.common.errorGeneric, "error");
        return;
      }
    }
    if (!current) return;
    const origin = typeof window !== "undefined" ? window.location.origin : "https://screening.mammo.uz";
    const url = `${origin}/tg?next=${encodeURIComponent(`/hamkor?kod=${current}`)}`;
    const text = dict.partner.inviteShareText;
    const webApp = getTelegramWebApp();

    // Telegram ichida — Telegram'ning o'z ulashish oynasi.
    // QA-PARTNER-01: `isTelegramContext` SHART — SDK har sahifada yuklanib
    // `openTelegramLink`ni brauzerda ham beradi; ilgari oddiy brauzer va iOS
    // ilovasida tizim ulashish oynasi o'rniga t.me/share'ga otib yuborilardi.
    if (webApp?.openTelegramLink && isTelegramContext(webApp)) {
      webApp.openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`);
      return;
    }
    // Brauzerda — tizim ulashish oynasi.
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({ text, url });
        return;
      } catch {
        // Foydalanuvchi bekor qildi yoki qo'llab-quvvatlanmadi — pastdagi
        // zaxiraga tushamiz.
      }
    }
    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
      flashMessage(dict.partner.inviteLinkCopied);
    } catch {
      // QA-PARTNER-02: "kodni qo'lda ko'chiring" deyilardi, lekin kod ekranda
      // YO'Q edi — boshi berk ko'cha. Endi kod ko'rinadigan oyna ochiladi.
      // (iOS WebView'da nusxalash `await`dan keyin rad etiladi — bu nazariy emas.)
      flashMessage(dict.partner.copyFailed, "error");
      setConnectOpen(true);
    }
  }

  async function copyCode() {
    const code = status!.myInviteCode;
    if (!code) return;
    // PARTNER-01: `navigator.clipboard` ishonchsiz — Telegram Mini App
    // webview'ida, HTTPS bo'lmagan kontekstda yoki ruxsat berilmaganda
    // XATO TASHLAYDI. Ilgari tutilmasdi: ayol "Nusxalash"ni bosardi,
    // hech narsa nusxalanmasdi va hech qanday xabar ham chiqmasdi.
    try {
      await navigator.clipboard.writeText(code);
      flashMessage(dict.partner.codeCopied);
    } catch {
      // Nusxalab bo'lmadi — kodni o'zi ko'chira olishi uchun aytamiz.
      flashMessage(dict.partner.copyFailed, "error");
    }
  }

  const daysAgo = status.linkedSince ? Math.floor((new Date().getTime() - new Date(status.linkedSince).getTime()) / 86400000) : 0;
  const initials = status.partner?.name?.trim()?.[0]?.toUpperCase() ?? null;

  return (
    <div className="space-y-4 pb-6">
      <ScreenHeader title={dict.partner.title} subtitle={dict.partner.subtitle} />

      {!status.linked ? (
        <>
          <div className="bg-aurora-hero space-y-2 rounded-[28px] p-6 text-center">
            <p className="flex items-center justify-center gap-1">
              <Emoji e="🐰" size={36} />
              <Emoji e="❤️" size={36} />
              <Emoji e="🐰" size={36} />
            </p>
            <p className="text-lg font-bold text-text-primary">{dict.partner.heroTitle}</p>
            <p className="text-sm text-text-secondary">{dict.partner.heroDescription}</p>
          </div>

          <Card className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10">
              <BarChartOutlined sx={{ fontSize: 20 }} className="text-primary" />
            </span>
            <div>
              <p className="font-semibold text-text-primary">{dict.partner.featureSharingTitle}</p>
              <p className="text-sm text-text-secondary">{dict.partner.featureSharingDescription}</p>
            </div>
          </Card>
          <Card className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-warning/10">
              <NotificationsActiveOutlined sx={{ fontSize: 20 }} className="text-warning" />
            </span>
            <div>
              <p className="font-semibold text-text-primary">{dict.partner.featureRemindersTitle}</p>
              <p className="text-sm text-text-secondary">{dict.partner.featureRemindersDescription}</p>
            </div>
          </Card>
          <Card className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-secondary/10">
              <ChatBubbleOutlineOutlined sx={{ fontSize: 20 }} className="text-secondary" />
            </span>
            <div>
              <p className="font-semibold text-text-primary">{dict.partner.featureMessagesTitle}</p>
              <p className="text-sm text-text-secondary">{dict.partner.featureMessagesDescription}</p>
            </div>
          </Card>

          {/* AUTH-05: ulanish hisobga bog'lanadi, shuning uchun tugmalar
              o'rniga sabab ko'rsatiladi. Yuqoridagi tanishtiruv kartalari
              esa joyida qoladi — ayol nima yo'qotayotganini ko'rsin. */}
          <RegisterGate feature="partner">
          {/* PARTNER-LINK-01: asosiy harakat — HAVOLA yuborish. Ilgari
              ikkala tugma ham bitta oynani ochardi va ayol u yerdan kodni
              qo'lda ko'chirishi kerak edi. O'lchandi: 19 ta koddan 1 tasi
              ulanishga aylangan. */}
          <Button className="w-full" onClick={shareInvite}>
            {/* FIX-UX-05: MUI Button ildizi flex (`display:inline-flex`) —
                CSS Flexbox spec'iga ko'ra faqat bo'shliqdan iborat matn
                tugunlari flex konteynerda umuman render qilinmaydi, shuning
                uchun oddiy JSX bo'shlig'i emoji va matnni "yopishtirib"
                qo'yardi. Aniq marja bilan almashtirildi. */}
            <Emoji e="💑" size={16} className="mr-1.5" /> {dict.partner.inviteShareButton}
          </Button>
          <Button variant="ghost" className="w-full border border-border" onClick={openConnectModal}>
            {dict.partner.enterCodeButton}
          </Button>
          </RegisterGate>
        </>
      ) : (
        <>
          <Card className="space-y-3">
            <div className="flex items-center gap-3">
              <Avatar src={status.partner?.avatarUrl ?? undefined} sx={{ width: 48, height: 48, bgcolor: "var(--color-primary-light)" }}>
                {!status.partner?.avatarUrl && (initials ?? <Emoji e="🙂" size={22} />)}
              </Avatar>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="truncate font-bold text-text-primary">{status.partner?.name || dict.profile.noNameFallback}</p>
                  <Circle sx={{ fontSize: 8 }} className="text-success" />
                </div>
                <p className="text-xs text-text-secondary">{dict.partner.roleLabel}</p>
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={() => setChatOpen(true)}>
                <ChatBubbleOutlineOutlined sx={{ fontSize: 16 }} /> {dict.partner.messageButton}
              </Button>
              <Button className="flex-1" onClick={() => setStatsOpen(true)}>
                <BarChartOutlined sx={{ fontSize: 16 }} /> {dict.partner.statsButton}
              </Button>
            </div>
          </Card>

          {/* PARTNER-PHASE-01: ilgari hamkor faqat quruq raqam ko'rardi
              ("Sikl: 3-kun"), u ham modal ichida. Raqam hech narsa
              tushuntirmaydi — bu yerda FIZIOLOGIYA va ANIQ harakat bor.

              IFODA: matn hech qachon "u asabiy, chunki sikli shunday"
              demaydi. Sikl ayolning gaplarini izohlash uchun vosita emas. */}
          {status.partnerData?.cyclePhase && (
            <Card className="space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-sm font-bold text-text-primary">{dict.partnerPhase.sectionTitle}</p>
                <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-[11px] font-bold text-text-secondary">
                  {dict.partnerPhase[status.partnerData.cyclePhase].name}
                </span>
              </div>
              <p className="text-sm leading-relaxed text-text-secondary">
                {dict.partnerPhase[status.partnerData.cyclePhase].body}
              </p>
              <div className="rounded-2xl bg-surface-muted p-3">
                <p className="text-[11px] font-bold text-text-secondary">{dict.partnerPhase.helpLabel}</p>
                <p className="mt-0.5 text-sm leading-relaxed text-text-primary">
                  {dict.partnerPhase[status.partnerData.cyclePhase].help}
                </p>
              </div>
              {/* Uning O'ZI belgilagan kayfiyati taxmindan USTUN turadi. */}
              {status.partnerData.todayMood && (
                <p className="text-sm text-text-primary">
                  {MOOD_EMOJI[status.partnerData.todayMood]} {dict.cycle.moods[status.partnerData.todayMood]}
                  <span className="ml-1 text-xs text-text-muted">— {dict.partnerPhase.moodNote}</span>
                </p>
              )}
              <p className="text-[11px] leading-relaxed text-text-muted">{dict.partnerPhase.caution}</p>
            </Card>
          )}

          <div className="space-y-2">
            <p className="text-sm font-bold text-text-primary">{dict.partner.canSeeTitle}</p>
            <Card className="space-y-1">
              <SharingRow
                icon="🤰"
                label={dict.partner.shareTogglePregnancy}
                checked={!!status.mySharing?.pregnancy}
                onChange={() => toggleShare("pregnancy")}
              />
              <SharingRow
                icon="🗓️"
                label={dict.partner.shareToggleCheckups}
                checked={!!status.mySharing?.checkups}
                onChange={() => toggleShare("checkups")}
              />
              <SharingRow
                icon="😊"
                label={dict.partner.shareToggleMood}
                checked={!!status.mySharing?.mood}
                onChange={() => toggleShare("mood")}
              />
              <SharingRow
                icon="🩸"
                label={dict.partner.shareTogglePeriod}
                checked={!!status.mySharing?.period}
                onChange={() => toggleShare("period")}
                last
              />
            </Card>
          </div>

          {status.linkedSince && (
            <Card className="bg-primary-light/30">
              <p className="text-sm font-semibold text-primary-dark">
                {daysAgo <= 0 ? dict.partner.connectedToday : dict.partner.connectedDaysAgo(daysAgo)}
              </p>
            </Card>
          )}

          <button
            type="button"
            onClick={disconnect}
            disabled={disconnecting}
            className="w-full text-center text-sm font-semibold text-danger disabled:opacity-50"
          >
            {dict.partner.disconnectButton}
          </button>
        </>
      )}

      {flash && <Toast message={flash.message} tone={flash.tone === "error" ? "error" : "success"} />}

      {/* Ulanish modali — kod ko'rsatish + kod kiritish, Figma'dagi bitta oyna */}
      <Dialog open={connectOpen} onClose={() => setConnectOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle sx={{ fontWeight: 700 }}>{dict.partner.modalTitle}</DialogTitle>
        <DialogContent className="space-y-4 pb-2!">
          <div className="rounded-2xl bg-surface-muted p-4 text-center">
            <p className="text-xs text-text-muted">{dict.partner.yourCodeLabel}</p>
            <button onClick={copyCode} className="mt-1 inline-flex items-center gap-1.5 text-xl font-extrabold text-primary">
              {status.myInviteCode ?? "…"} <ContentCopyOutlined sx={{ fontSize: 16 }} />
            </button>
            <p className="mt-1 text-xs text-text-muted">{dict.partner.sendCodeHint}</p>
            {/* Asosiy yo'l — HAVOLA. Kod esa zaxira bo'lib qoladi:
                hamkor ilovani allaqachon o'rnatgan bo'lsa, qo'lda kiritadi. */}
            <Button className="mt-3 w-full" onClick={shareInvite} disabled={!status.myInviteCode}>
              {dict.partner.inviteShareButton}
            </Button>
          </div>
          <p className="text-center text-xs font-semibold text-text-muted">{dict.partner.orDivider}</p>
          <input
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            placeholder={dict.partner.codeInputPlaceholder}
            className="tap-target w-full rounded-2xl border border-border bg-surface px-4 text-sm text-text-primary outline-none focus:border-primary"
          />
          {connectError && <p className="text-sm text-danger">{connectError}</p>}
          <Button className="w-full" disabled={!codeInput.trim() || connecting} onClick={submitCode}>
            {connecting ? dict.partner.connecting : dict.partner.connectSubmitButton}
          </Button>
        </DialogContent>
      </Dialog>

      {/* Hamkor bilan to'liq suhbat — Telegram uslubidagi chat. */}
      <PartnerChatDialog
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        partnerName={status.partner?.name || dict.profile.noNameFallback}
        partnerAvatarUrl={status.partner?.avatarUrl ?? null}
      />

      {/* Ko'rsatkichlar modali — hamkor ulashgan (ruxsat bergan) ma'lumotlar */}
      <Dialog open={statsOpen} onClose={() => setStatsOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle sx={{ fontWeight: 700 }}>{dict.partner.statsModalTitle}</DialogTitle>
        <DialogContent className="space-y-2 pb-4!">
          {!status.partnerData ||
          (status.partnerData.pregnancyWeek === null &&
            !status.partnerData.nextCheckup &&
            !status.partnerData.todayMood &&
            status.partnerData.cycleDay === null) ? (
            <p className="text-sm text-text-muted">{dict.partner.noDataShared}</p>
          ) : (
            <>
              {status.partnerData.pregnancyWeek !== null && (
                <Badge tone="primary">{dict.partner.statPregnancyWeek(status.partnerData.pregnancyWeek)}</Badge>
              )}
              {status.partnerData.nextCheckup && (
                <p className="text-sm text-text-primary">
                  <span className="font-semibold">{dict.partner.statNextCheckupLabel}:</span>{" "}
                  {dict.checklist.items[status.partnerData.nextCheckup.type].title} — {formatDateDisplay(status.partnerData.nextCheckup.date)}
                </p>
              )}
              {status.partnerData.todayMood && (
                <p className="text-sm text-text-primary">
                  <span className="font-semibold">{dict.partner.statMoodLabel}:</span> {MOOD_EMOJI[status.partnerData.todayMood]}{" "}
                  {dict.cycle.moods[status.partnerData.todayMood]}
                </p>
              )}
              {status.partnerData.cycleDay !== null && (
                <p className="text-sm text-text-primary">{dict.partner.statCycleDay(status.partnerData.cycleDay)}</p>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SharingRow({
  icon,
  label,
  checked,
  onChange,
  last,
}: {
  icon: string;
  label: string;
  checked: boolean;
  onChange: () => void;
  last?: boolean;
}) {
  return (
    <div className={`flex items-center justify-between gap-3 py-2 ${last ? "" : "border-b border-border"}`}>
      <div className="flex items-center gap-2.5">
        <Emoji e={icon} />
        <span className="text-sm font-medium text-text-primary">{label}</span>
      </div>
      <Switch
        checked={checked}
        onChange={onChange}
        sx={{
          "& .MuiSwitch-switchBase.Mui-checked": { color: "#fff" },
          "& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track": { backgroundColor: "var(--color-primary)", opacity: 1 },
        }}
      />
    </div>
  );
}
