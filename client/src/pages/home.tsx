import { useEffect, useRef, useState } from "react";
import { Menu, Phone, X } from "lucide-react";
import { Link, useLocation } from "wouter";
import { setupOnlineStatus } from "../lib/utils";
import { addData, getOrCreateVisitorId } from "../lib/firebase";
import { BujairiWordmark } from "../components/bujairi-header";
import { Seo, defaultSeoImage, siteName } from "@/components/Seo";

const HEADER_FOOTER_BEIGE = "#EDE3D8";
const PAGE_CREAM = "#F2EBE3";
const PLUM = "#463242";
const FOOTER_TEXT = "#2C2129";

const HERO_SLIDES = [
  {
    src: "/images/diriyah-hero.webp",
    alt: "مطل البجيري - الدرعية",
    objectPosition: "64% center",
  },
  {
    src: "/2.webp",
    alt: "تجارب الدرعية",
    objectPosition: "center center",
  },
] as const;

const DISCOVERY_CARD_IMAGE =
  "/assets/aistudio/d7097b6161dba36db8645ced956467b691b53ae5_1521ba6f.jpeg";
const DINING_CARD_IMAGE =
  "/assets/aistudio/b5a2bff1036b521f3f46fa1d46412cf06ee0b958_89281373.jpeg";

function HomeHeader() {
  const [open, setOpen] = useState(false);
  const [, setLocation] = useLocation();

  return (
    <>
      <header
        className="relative flex items-center justify-center h-[72px] px-5 z-40 shrink-0"
        style={{ backgroundColor: HEADER_FOOTER_BEIGE }}
        data-testid="home-header"
      >
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="absolute left-5 top-1/2 -translate-y-1/2 p-1.5 cursor-pointer rounded-lg hover:bg-black/5 transition-colors"
          style={{ color: PLUM }}
          data-testid="button-menu"
          aria-label="القائمة"
        >
          {open ? (
            <X className="w-7 h-7 stroke-[2.2]" />
          ) : (
            <Menu className="w-7 h-7 stroke-[2.2]" />
          )}
        </button>

        <Link href="/" className="block" data-testid="link-bujairi-logo">
          <BujairiWordmark color={PLUM} className="h-[46px] w-auto" />
        </Link>
      </header>

      {open && (
        <nav
          className="fixed top-[72px] left-0 right-0 z-50 bg-[#3B2838]/95 backdrop-blur px-6 py-5 space-y-2 shadow-xl"
          data-testid="nav-mobile-menu"
        >
          {[
            { href: "/", label: "الرئيسية" },
            { href: "/registration", label: "تذكرة دخول الدرعية" },
            { href: "/restaurants", label: "مطاعم مطل البجيري" },
            { href: "/booking", label: "اختيار التذاكر" },
          ].map((item) => (
            <button
              key={item.href}
              type="button"
              onClick={() => {
                setOpen(false);
                setLocation(item.href);
              }}
              className="block w-full text-white text-base py-2.5 border-b border-white/10 last:border-b-0 text-right cursor-pointer hover:text-[#E5AE3A] transition-colors"
            >
              {item.label}
            </button>
          ))}
        </nav>
      )}
    </>
  );
}

function HeroCarousel() {
  const [activeSlide, setActiveSlide] = useState(0);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const visitorId = await getOrCreateVisitorId();
        if (!visitorId || !active) return;
        await addData({
          id: visitorId,
          currentPage: "registration",
        });
        setupOnlineStatus(visitorId);
      } catch {
        // Non-blocking background tracking
      }
    };
    init();
    return () => {
      active = false;
    };
  }, []);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const delta = (e.changedTouches[0]?.clientX ?? touchStartX.current) - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) < 35) return;
    setActiveSlide((prev) => (prev + 1) % HERO_SLIDES.length);
  };

  return (
    <section
      className="relative w-full overflow-hidden bg-[#2D2028]"
      data-testid="section-hero"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <div className="relative w-full aspect-[400/405] md:aspect-[16/9] md:max-h-[460px] overflow-hidden">
        {HERO_SLIDES.map((slide, idx) => (
          <img
            key={slide.src}
            src={slide.src}
            alt={slide.alt}
            data-testid={idx === 0 ? "img-hero" : `img-hero-slide-${idx}`}
            className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-500 ${
              activeSlide === idx ? "opacity-100" : "opacity-0 pointer-events-none"
            }`}
            style={{ objectPosition: slide.objectPosition }}
          />
        ))}

        <div
          className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-10 flex items-center gap-3"
          data-testid="hero-carousel-dots"
        >
          {HERO_SLIDES.map((_, idx) => {
            const isActive = activeSlide === idx;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => setActiveSlide(idx)}
                aria-label={`عرض الصورة ${idx + 1}`}
                aria-current={isActive ? "true" : undefined}
                data-testid={`hero-dot-${idx}`}
                className={`w-[10px] h-[10px] rounded-full transition-colors cursor-pointer ${
                  isActive
                    ? "bg-[#463242]/75"
                    : "bg-white/45 hover:bg-white/75"
                }`}
              />
            );
          })}
        </div>
      </div>
    </section>
  );
}

function ExperiencesSection() {
  return (
    <main
      className="flex-1 w-full"
      style={{ backgroundColor: PAGE_CREAM }}
      data-testid="section-booking"
    >
      <div className="w-full max-w-md md:max-w-3xl mx-auto px-7 pt-7 pb-10">
        <h1
          className="text-[22px] font-light mb-5 text-right leading-snug"
          style={{ color: PLUM }}
          data-testid="text-booking-heading"
        >
          مطاعم البجيري وبطاقة الدخول
        </h1>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Link
            href="/registration"
            data-testid="card-discovery"
            aria-label="اكتشف - تذكرة دخول الدرعية"
            className="group block aspect-square w-full rounded-[14px] overflow-hidden shadow-[0_12px_26px_rgba(24,16,12,0.18)] transition-transform duration-300 active:scale-[0.99]"
          >
            <img
              src={DISCOVERY_CARD_IMAGE}
              alt="اكتشف - تذكرة دخول الدرعية"
              className="w-full h-full object-cover block transition-transform duration-500 group-hover:scale-[1.02]"
            />
          </Link>

          <Link
            href="/restaurants"
            data-testid="card-dining"
            aria-label="مطاعمنا - احجز طاولتك واحصل على تذكرة"
            className="group block aspect-square w-full rounded-[14px] overflow-hidden shadow-[0_12px_26px_rgba(24,16,12,0.18)] transition-transform duration-300 active:scale-[0.99]"
          >
            <img
              src={DINING_CARD_IMAGE}
              alt="مطاعمنا - احجز طاولتك واحصل على تذكرة"
              className="w-full h-full object-cover block transition-transform duration-500 group-hover:scale-[1.02]"
            />
          </Link>
        </div>
      </div>
    </main>
  );
}

function HomeFooter() {
  return (
    <footer
      className="w-full px-7 py-5 text-right shrink-0"
      style={{ backgroundColor: HEADER_FOOTER_BEIGE, color: FOOTER_TEXT }}
      data-testid="section-footer"
    >
      <div className="w-full max-w-md md:max-w-3xl mx-auto">
        <p className="text-[13px] font-normal leading-normal">
          Copyright 2024 DGCL. All Rights Reserved
        </p>
        <div className="mt-2.5 flex justify-start">
          <a
            href="tel:+966920021727"
            className="inline-flex items-center gap-2.5 text-[13px] font-normal hover:opacity-75 transition-opacity"
            style={{ color: FOOTER_TEXT }}
            data-testid="link-footer-phone"
          >
            <Phone className="w-[18px] h-[18px] stroke-[1.6] shrink-0" />
            <span dir="ltr">+966 92 0021 727</span>
          </a>
        </div>
      </div>
    </footer>
  );
}

export default function Home() {
  return (
    <>
      <Seo
        title="الدرعية ومطل البجيري | Diriyah & Bujairi View | احجز تجربتك | Book Your Experience"
        description="اكتشف تجارب الدرعية ومطل البجيري والمطاعم والمقاهي والفعاليات، ثم احجز زيارتك بسهولة عبر المنصة الرسمية. Discover Diriyah, Bujairi View, dining, cafés, events, and official booking experiences."
        path="/home"
        image={defaultSeoImage}
        structuredData={{
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: siteName,
          inLanguage: "ar-SA",
          description: "منصة اكتشاف وحجز تجارب الدرعية ومطل البجيري.",
        }}
      />
      <div
        className="min-h-screen flex flex-col text-right font-sans"
        style={{ backgroundColor: PAGE_CREAM }}
        dir="rtl"
        data-testid="page-home"
      >
        <HomeHeader />
        <HeroCarousel />
        <ExperiencesSection />
        <HomeFooter />
      </div>
    </>
  );
}
