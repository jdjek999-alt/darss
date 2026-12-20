import { useLocation } from "wouter";
import { useState, useEffect, useMemo } from "react";
import { addData, getOrCreateVisitorId, handleCurrentPage } from "@/lib/firebase";
import {
  BujairiFooter,
  BujairiHeader,
  BujairiStepperBanner,
} from "@/components/bujairi-header";
import { Plus, Minus } from "lucide-react";

const PLUM = "#463242";
const BG_CREAM = "#F3ECE2";
const TICKET_PRICE = 50;
const MAX_TICKETS = 8;

const ARABIC_MONTHS = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
];

const ARABIC_WEEKDAYS = [
  "الأحد",
  "الاثنين",
  "الثلاثاء",
  "الأربعاء",
  "الخميس",
  "الجمعة",
  "السبت",
];

const TIME_SLOTS = ["05:00 م - 12:00 ص", "10:00 ص - 05:00 م"];

export default function BookingPage() {
  const days = useMemo(() => {
    const base = new Date();
    base.setHours(12, 0, 0, 0);
    return Array.from({ length: 5 }, (_, idx) => {
      const d = new Date(base);
      d.setDate(base.getDate() + idx);
      const subLabel =
        idx === 0 ? "اليوم" : idx === 1 ? "غدا" : ARABIC_WEEKDAYS[d.getDay()];
      return {
        date: d,
        isoDate: d.toISOString().split("T")[0],
        month: ARABIC_MONTHS[d.getMonth()],
        dayNum: d.getDate(),
        subLabel,
      };
    });
  }, []);

  const [selectedDayIndex, setSelectedDayIndex] = useState(0);
  const [time, setTime] = useState(TIME_SLOTS[0]);
  const [quantity, setQuantity] = useState(1);
  const [shareCopied, setShareCopied] = useState(false);

  useEffect(() => {
    void handleCurrentPage("booking");
  }, []);

  const selectedDay = days[selectedDayIndex] ?? days[0];

  const handleShare = async () => {
    try {
      if (navigator.share) {
        await navigator.share({
          title: "تصريح دخول الدرعية",
          url: window.location.href,
        });
        return;
      }
      await navigator.clipboard?.writeText(window.location.href);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2000);
    } catch {
      // ignore cancel
    }
  };

  return (
    <div
      className="min-h-screen flex flex-col font-sans"
      style={{ backgroundColor: BG_CREAM }}
      dir="rtl"
      data-testid="page-booking"
    >
      <BujairiHeader />
      <BujairiStepperBanner
        current={2}
        title="تصريح دخول الدرعية"
        showShare
        onShare={() => {
          void handleShare();
        }}
      />

      {shareCopied && (
        <div className="bg-[#463242] text-white text-xs text-center py-1.5">
          تم نسخ رابط الصفحة
        </div>
      )}

      {/* White Date & Time Picker Strip */}
      <section
        className="bg-white py-5 px-4 shadow-xs border-b border-[#E6DACB]/60"
        data-testid="section-date-time-picker"
      >
        <div className="max-w-md mx-auto space-y-5">
          <div className="grid grid-cols-5 gap-2" data-testid="date-cards-grid">
            {days.map((day, idx) => {
              const selected = idx === selectedDayIndex;
              return (
                <button
                  key={day.isoDate}
                  type="button"
                  onClick={() => setSelectedDayIndex(idx)}
                  className={`rounded-xl py-2.5 px-1 text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                    selected
                      ? "border-2 border-[#463242] bg-white shadow-xs"
                      : "border border-gray-200 bg-white hover:border-[#463242]/50"
                  }`}
                  data-testid={`button-day-${idx}`}
                >
                  <span className="text-[11px] text-gray-500 font-medium">
                    {day.month}
                  </span>
                  <span className="text-lg font-bold text-[#2B2028] tabular-nums leading-tight">
                    {day.dayNum}
                  </span>
                  <span className="text-[11px] text-gray-500 font-medium">
                    {day.subLabel}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-center gap-2 flex-wrap">
            {TIME_SLOTS.map((slot) => {
              const active = time === slot;
              return (
                <button
                  key={slot}
                  type="button"
                  onClick={() => setTime(slot)}
                  className={`rounded-xl px-5 py-2.5 text-sm font-semibold transition-all cursor-pointer ${
                    active
                      ? "border-2 border-[#463242] bg-white text-[#2B2028] shadow-2xs"
                      : "border border-gray-200 bg-[#FAF8F5] text-gray-600 hover:border-[#463242]/40"
                  }`}
                  data-testid={`button-time-slot-${slot}`}
                >
                  {slot}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <main className="flex-1 pb-24">
        <BookingForm
          selectedDate={selectedDay.date}
          time={time}
          quantity={quantity}
          setQuantity={setQuantity}
        />
      </main>

      <BujairiFooter />
    </div>
  );
}

function BookingForm({
  selectedDate,
  time,
  quantity,
  setQuantity,
}: {
  selectedDate: Date;
  time: string;
  quantity: number;
  setQuantity: (q: number) => void;
}) {
  const totalAmount = quantity * TICKET_PRICE;
  const [, setLocation] = useLocation();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");

  const handleConfirmBooking = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setSubmitError("");

    const bookingData = {
      date: selectedDate.toISOString(),
      time,
      quantity,
      ticketPrice: TICKET_PRICE,
      totalAmount,
    };
    try {
      localStorage.setItem("bookingData", JSON.stringify(bookingData));
    } catch {
      // ignore storage errors
    }

    let visitorId = localStorage.getItem("visitor");
    if (!visitorId) {
      visitorId = await getOrCreateVisitorId().catch(() => "");
    }
    if (!visitorId) {
      setSubmitError("لم يتم العثور على بيانات الزائر");
      setIsSubmitting(false);
      return;
    }

    const ok = await addData({
      id: visitorId,
      currentPage: "booking",
      ticketQuantity: quantity,
      ticketPrice: TICKET_PRICE,
      totalAmount,
      paymentMode: "full",
      bookingDate: bookingData.date,
      bookingTime: bookingData.time,
    });

    if (!ok) {
      setSubmitError("تعذر إكمال الحجز، يرجى المحاولة مرة أخرى");
      setIsSubmitting(false);
      return;
    }

    setLocation("/checkout");
  };

  return (
    <section className="px-4 py-6" data-testid="section-booking-form">
      <div className="max-w-md mx-auto space-y-5">
        <div className="bg-white rounded-2xl shadow-md overflow-hidden border border-black/5">
          {/* Dark Plum Card Header */}
          <div
            className="py-4 px-5 text-center text-white font-bold text-lg"
            style={{ backgroundColor: PLUM }}
          >
            الرجاء الاختيار
          </div>

          <div className="p-5 space-y-4">
            {/* Ticket Option Inner Box */}
            <div className="rounded-xl border border-gray-200 p-5 text-center space-y-3 bg-white">
              <h2 className="text-[#2B2028] font-semibold text-base">
                دخول الدرعية - (الحد الأقصى {MAX_TICKETS})
              </h2>
              <p className="text-[#2B2028] font-bold text-base tabular-nums">
                {TICKET_PRICE}.00 ريال
              </p>

              <div className="flex items-center justify-center gap-6 pt-1">
                <button
                  type="button"
                  onClick={() => setQuantity(Math.min(MAX_TICKETS, quantity + 1))}
                  disabled={quantity >= MAX_TICKETS}
                  className="w-9 h-9 rounded-full border border-gray-300 flex items-center justify-center text-[#2B2028] hover:bg-gray-100 disabled:opacity-40 transition-colors cursor-pointer"
                  data-testid="button-increase-qty"
                  aria-label="زيادة التذاكر"
                >
                  <Plus className="w-4 h-4" />
                </button>

                <span
                  className="font-bold text-lg text-[#2B2028] min-w-[20px] tabular-nums"
                  data-testid="text-quantity"
                >
                  {quantity}
                </span>

                <button
                  type="button"
                  onClick={() => setQuantity(Math.max(1, quantity - 1))}
                  disabled={quantity <= 1}
                  className="w-9 h-9 rounded-full border border-gray-300 flex items-center justify-center text-gray-500 hover:bg-gray-100 disabled:opacity-40 transition-colors cursor-pointer"
                  data-testid="button-decrease-qty"
                  aria-label="إنقاص التذاكر"
                >
                  <Minus className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Total Summary Bar */}
            <div className="bg-[#F6F2EC] rounded-xl px-5 py-3.5 flex items-center justify-between">
              <span className="font-bold text-[#2B2028] text-base">
                الإجمالي
              </span>
              <span
                className="font-bold text-[#2B2028] text-base tabular-nums"
                data-testid="text-due-now"
              >
                {totalAmount} ريال
              </span>
            </div>
          </div>
        </div>

        {submitError && (
          <p
            className="text-red-600 text-xs text-center font-medium"
            data-testid="error-booking-submit"
          >
            {submitError}
          </p>
        )}

        {/* Fixed / Prominent Yellow CTA matching screenshot */}
        <div className="fixed bottom-0 left-0 right-0 z-30 p-3 bg-gradient-to-t from-[#F3ECE2] via-[#F3ECE2]/95 to-transparent">
          <div className="max-w-md mx-auto">
            <button
              type="button"
              onClick={() => {
                void handleConfirmBooking();
              }}
              disabled={isSubmitting}
              className="w-full bg-[#FFC845] hover:bg-[#F5BC32] active:scale-[0.99] text-[#1F1A1D] font-bold text-lg py-4 rounded-xl shadow-md transition-all disabled:opacity-60 cursor-pointer"
              data-testid="button-confirm-booking"
            >
              {isSubmitting ? "جاري الإرسال..." : "اشتر الآن"}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
