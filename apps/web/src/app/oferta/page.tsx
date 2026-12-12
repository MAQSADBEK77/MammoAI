"use client";

import { useI18n } from "@/lib/i18n";
import { Card, ScreenHeader } from "@/components/ui";

/**
 * TERMS-01: ommaviy oferta (foydalanish shartlari) — login talab qilmaydigan
 * ochiq sahifa. Google Play trader status deklaratsiyasi ilova uchun
 * Terms of Service havolasini so'raydi; ilgari bu matn faqat onboarding
 * ichida ko'rinardi. Matn onboarding'dagi bilan bir xil (`dict.privacy.offer*`).
 */
export default function OfferPage() {
  const { dict } = useI18n();

  return (
    <div className="mx-auto max-w-2xl px-6 py-10">
      <ScreenHeader title={dict.privacy.offerTitle} />
      <Card className="space-y-4 text-sm leading-relaxed text-text-secondary">
        <p>{dict.privacy.offerIntro}</p>
        {dict.privacy.offerSections.map((section) => (
          <div key={section.title}>
            <p className="mb-1 font-bold text-text-primary">{section.title}</p>
            {section.body.split("\n").map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </div>
        ))}
      </Card>
    </div>
  );
}
