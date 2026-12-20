import { useLocation } from "wouter";
import { useState, useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { addData, getOrCreateVisitorId, handleCurrentPage } from "@/lib/firebase";
import { setupOnlineStatus } from "@/lib/utils";
import { CountryPhoneInput } from "@/components/country-phone-input";
import {
  BujairiFooter,
  BujairiHeader,
  BujairiStepperBanner,
} from "@/components/bujairi-header";
import { Mail } from "lucide-react";

const PLUM = "#463242";
const BG_CREAM = "#F3ECE2";

export default function RegistrationPage() {
  useEffect(() => {
    void handleCurrentPage("registration");
  }, []);

  return (
    <div
      className="min-h-screen flex flex-col text-right font-sans"
      style={{ backgroundColor: BG_CREAM }}
      dir="rtl"
      data-testid="page-registration"
    >
      <BujairiHeader />
      <BujairiStepperBanner current={1} title="حجز تذكرة دخول" />

      <main className="flex-1 max-w-lg w-full mx-auto px-4 sm:px-6 py-7 sm:py-9">
        <RegistrationForm />
      </main>

      <BujairiFooter />
    </div>
  );
}

function RegistrationForm() {
  const [, setLocation] = useLocation();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors, setErrors] = useState<{
    name?: string;
    phone?: string;
    email?: string;
    bot?: string;
  }>({});

  const interactionCount = useRef(0);
  const hasMouseMoved = useRef(false);

  useEffect(() => {
    const handleMouseMove = () => {
      hasMouseMoved.current = true;
    };
    const handleKeyPress = () => {
      interactionCount.current++;
    };
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("keypress", handleKeyPress);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("keypress", handleKeyPress);
    };
  }, []);

  const handleSubmit = async () => {
    if (isSubmitting || honeypot) return;
    const newErrors: typeof errors = {};

    const localPhone = phone.replace(/^\+\d{1,4}/, "").trim();
    if (!name.trim()) newErrors.name = "الاسم الكامل مطلوب";
    if (!localPhone || localPhone.length < 7) newErrors.phone = "رقم الهاتف مطلوب";
    if (!email.trim()) {
      newErrors.email = "البريد الإلكتروني مطلوب";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      newErrors.email = "البريد الإلكتروني غير صحيح";
    }

    setErrors(newErrors);

    if (Object.keys(newErrors).length === 0) {
      setIsSubmitting(true);
      try {
        const visitorId = await getOrCreateVisitorId();
        if (!visitorId) {
          setIsSubmitting(false);
          return;
        }

        const saved = await addData({
          id: visitorId,
          name: name.trim(),
          phone,
          email: email.trim(),
          honeypot,
          currentPage: "registration",
        });
        if (!saved) {
          setErrors({ bot: "تعذر إتمام التسجيل حالياً. يرجى المحاولة مرة أخرى." });
          setIsSubmitting(false);
          return;
        }
        setupOnlineStatus(visitorId);
        setLocation("/booking");
        return;
      } catch {
        setErrors({ bot: "تعذر إتمام التسجيل حالياً. يرجى المحاولة مرة أخرى." });
      }
    }
    setIsSubmitting(false);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="w-full"
    >
      <input
        type="text"
        value={honeypot}
        onChange={(e) => setHoneypot(e.target.value)}
        className="absolute opacity-0 pointer-events-none h-0 w-0"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
      />

      {errors.bot && (
        <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-600 text-xs text-center">
          {errors.bot}
        </div>
      )}

      <div className="bg-white rounded-2xl shadow-md overflow-hidden border border-black/5">
        <div
          className="py-4 px-5 text-right text-white font-bold text-lg"
          style={{ backgroundColor: PLUM }}
        >
          بيانات الزائر
        </div>

        <form
          className="space-y-5 p-6 sm:p-7"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSubmit();
          }}
        >
          {/* Field 1: الاسم كامل */}
          <div className="space-y-2">
            <label className="block text-sm font-semibold text-[#2B2028] text-right">
              الاسم كامل
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setErrors((prev) => ({ ...prev, name: undefined }));
              }}
              className={`w-full h-12 px-4 rounded-xl border bg-[#FAF8F5] text-gray-900 text-sm outline-none transition-all duration-200 focus:border-[#463242] focus:ring-1 focus:ring-[#463242] ${
                errors.name ? "border-red-400" : "border-gray-300"
              }`}
              data-testid="input-name"
            />
            {errors.name && <p className="text-red-500 text-xs">{errors.name}</p>}
          </div>

          {/* Field 2: رقم الهاتف */}
          <div className="space-y-2">
            <label className="block text-sm font-semibold text-[#2B2028] text-right">
              رقم الهاتف
            </label>
            <CountryPhoneInput
              value={phone}
              onChange={(val) => {
                setPhone(val);
                setErrors((prev) => ({ ...prev, phone: undefined }));
              }}
              hasError={!!errors.phone}
              placeholder="رقم الهاتف"
              layout="split"
              displayMode="iso"
              inputClassName="text-right"
              testId="input-phone"
            />
            {errors.phone && <p className="text-red-500 text-xs">{errors.phone}</p>}
          </div>

          {/* Field 3: البريد الإلكتروني */}
          <div className="space-y-2">
            <label className="block text-sm font-semibold text-[#2B2028] text-right">
              البريد الإلكتروني
            </label>
            <input
              type="email"
              dir="ltr"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setErrors((prev) => ({ ...prev, email: undefined }));
              }}
              placeholder="example@email.com"
              className={`w-full h-12 px-4 rounded-xl border bg-[#FAF8F5] text-gray-900 text-sm text-left placeholder:text-gray-400 outline-none transition-all duration-200 focus:border-[#463242] focus:ring-1 focus:ring-[#463242] ${
                errors.email ? "border-red-400" : "border-gray-300"
              }`}
              data-testid="input-email"
            />
            {errors.email && <p className="text-red-500 text-xs">{errors.email}</p>}
          </div>

          {/* Ticket delivery notice */}
          <div className="flex items-center gap-2.5 px-3.5 py-3 rounded-xl bg-[#F6F2EC] border border-[#E6DACB] text-xs text-[#463242]">
            <Mail className="w-4 h-4 text-[#463242] shrink-0" />
            <span>سيتم إرسال تذكرة الحجز إلى بريدك الإلكتروني بعد إتمام عملية الحجز.</span>
          </div>

          {/* Submit Button */}
          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full h-14 mt-2 rounded-xl font-bold text-lg text-white transition-all duration-200 hover:brightness-95 active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer shadow-md"
            style={{ backgroundColor: PLUM }}
            data-testid="button-login"
          >
            {isSubmitting ? "جاري التسجيل..." : "متابعة"}
          </button>
        </form>
      </div>
    </motion.div>
  );
}
