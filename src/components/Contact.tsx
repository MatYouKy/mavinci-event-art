'use client';

import { useEffect, useState } from 'react';
import { Mail, Phone, MapPin } from 'lucide-react';
import { SITE } from '@/lib/SEO/site';
import ContactForm from './ContactForm';
import InquiryWizard from './inquiry/InquiryWizard';
import CityMapEmbed from './CityMapEmbed/CityMapEmbed';

export default function Contact() {
  const [formCategory, setFormCategory] = useState<'event_inquiry' | 'team_join'>('event_inquiry');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('career') === 'true') {
        setFormCategory('team_join');
      }
    }
  }, []);

  return (
    <section id="kontakt" className="relative py-24 md:py-32 bg-[#1c1f33] overflow-hidden" aria-labelledby="contact-heading">
      <div className="absolute inset-0 opacity-10">
        <svg className="absolute inset-0 w-full h-full" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <pattern id="contact-dots" x="0" y="0" width="40" height="40" patternUnits="userSpaceOnUse">
              <circle cx="2" cy="2" r="1" fill="#d3bb73" />
            </pattern>
            <pattern id="contact-lines" x="0" y="0" width="80" height="80" patternUnits="userSpaceOnUse">
              <path d="M0 40 L80 40" stroke="#800020" strokeWidth="0.5" opacity="0.3" />
              <path d="M40 0 L40 80" stroke="#800020" strokeWidth="0.5" opacity="0.3" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#contact-dots)" />
          <rect width="100%" height="100%" fill="url(#contact-lines)" />
        </svg>
      </div>
      <div className="absolute inset-0 opacity-5">
        <div className="absolute top-0 left-1/4 w-96 h-96 bg-[#d3bb73] rounded-full blur-3xl"></div>
        <div className="absolute bottom-0 right-1/4 w-96 h-96 bg-[#800020] rounded-full blur-3xl"></div>
      </div>

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-16 md:mb-20">
          <div className="inline-block">
            <span className="text-[#d3bb73] text-sm md:text-base font-light tracking-widest uppercase mb-4 block animate-[fadeIn_0.6s_ease-out]">
              Rozpocznijmy współpracę
            </span>
            <h2 id="contact-heading" className="text-3xl sm:text-4xl md:text-5xl font-light text-[#e5e4e2] mb-6 animate-[fadeIn_0.8s_ease-out]">
              Zorganizujmy Twój Event
            </h2>
            <div className="h-1 w-24 bg-gradient-to-r from-transparent via-[#d3bb73] to-transparent mx-auto animate-[scaleIn_1s_ease-out]"></div>
          </div>
        </div>

        <div className="grid lg:grid-cols-2 gap-12 md:gap-16">
          <div className="space-y-8 animate-[fadeInLeft_0.8s_ease-out]">
            <div className="prose prose-invert max-w-none">
              <p className="text-[#e5e4e2]/80 text-lg font-light leading-relaxed mb-6">
                Skontaktuj się z nami — przygotujemy bezpłatną wycenę bez zobowiązań.
              </p>
              <div className="mb-8">
                <p className="text-[#d3bb73] text-sm font-light tracking-wider uppercase mb-3">
                  Realizujemy eventy w województwach:
                </p>
                <div className="flex flex-wrap gap-2">
                  <span className="px-3 py-1.5 bg-[#d3bb73]/10 border border-[#d3bb73]/20 rounded-full text-[#e5e4e2]/80 text-sm">
                    Warmińsko-Mazurskie
                  </span>
                  <span className="px-3 py-1.5 bg-[#d3bb73]/10 border border-[#d3bb73]/20 rounded-full text-[#e5e4e2]/80 text-sm">
                    Kujawsko-Pomorskie
                  </span>
                  <span className="px-3 py-1.5 bg-[#d3bb73]/10 border border-[#d3bb73]/20 rounded-full text-[#e5e4e2]/80 text-sm">
                    Pomorskie
                  </span>
                  <span className="px-3 py-1.5 bg-[#d3bb73]/10 border border-[#d3bb73]/20 rounded-full text-[#e5e4e2]/80 text-sm">
                    Mazowieckie
                  </span>
                </div>
              </div>
            </div>

            <div className="space-y-6">
              <div className="group flex items-start gap-4 p-4 rounded-xl hover:bg-[#d3bb73]/5 transition-all duration-300">
                <div className="flex-shrink-0 w-12 h-12 rounded-full bg-[#d3bb73]/10 flex items-center justify-center group-hover:bg-[#d3bb73]/20 transition-all duration-300 group-hover:scale-110">
                  <Phone className="w-6 h-6 text-[#d3bb73]" />
                </div>
                <div>
                  <h3 className="text-[#e5e4e2] font-light text-lg mb-1">Telefon</h3>
                  <a href={SITE.phoneHref} className="text-[#e5e4e2]/70 hover:text-[#d3bb73] transition-colors duration-300">
                    {SITE.telephone}
                  </a>
                </div>
              </div>

              <div className="group flex items-start gap-4 p-4 rounded-xl hover:bg-[#d3bb73]/5 transition-all duration-300">
                <div className="flex-shrink-0 w-12 h-12 rounded-full bg-[#d3bb73]/10 flex items-center justify-center group-hover:bg-[#d3bb73]/20 transition-all duration-300 group-hover:scale-110">
                  <Mail className="w-6 h-6 text-[#d3bb73]" />
                </div>
                <div>
                  <h3 className="text-[#e5e4e2] font-light text-lg mb-1">Email</h3>
                  <a href="mailto:biuro@mavinci.pl" className="text-[#e5e4e2]/70 hover:text-[#d3bb73] transition-colors duration-300">
                    biuro@mavinci.pl
                  </a>
                </div>
              </div>

              <div className="group flex items-start gap-4 p-4 rounded-xl hover:bg-[#d3bb73]/5 transition-all duration-300">
                <div className="flex-shrink-0 w-12 h-12 rounded-full bg-[#d3bb73]/10 flex items-center justify-center group-hover:bg-[#d3bb73]/20 transition-all duration-300 group-hover:scale-110">
                  <MapPin className="w-6 h-6 text-[#d3bb73]" />
                </div>
                <div>
                  <h3 className="text-[#e5e4e2] font-light text-lg mb-1">Biuro i magazyn</h3>
                  <p className="text-[#e5e4e2]/70">
                    {SITE.office.street}<br />
                    {SITE.office.postalCode} {SITE.office.city}, Polska
                  </p>
                </div>
              </div>
              <p className="px-4 text-sm text-[#e5e4e2]/70">
                Adres rejestrowy spółki: {SITE.registeredOffice.street}, {SITE.registeredOffice.postalCode} {SITE.registeredOffice.city}.
              </p>
              <p className="px-4 text-sm leading-relaxed text-[#e5e4e2]/70">
                Pod adresem Towarowa 20B znajduje się kilka budynków. Kieruj się dokładną pinezką naszego biura i magazynu na mapie poniżej.
              </p>
              <CityMapEmbed
                query={`${SITE.office.latitude},${SITE.office.longitude}`}
                title="MAVINCI — dokładna lokalizacja biura i magazynu, Towarowa 20B"
                zoom={18}
              />
              <div className="flex flex-wrap gap-4 px-4">
                <a href={SITE.office.directionsUrl} target="_blank" rel="noopener noreferrer"
                  className="rounded-full bg-[#d3bb73] px-6 py-3 text-sm font-medium text-[#1c1f33] hover:bg-[#d3bb73]/90">
                  Wyznacz trasę do biura i magazynu
                </a>
                <a href={SITE.office.mapsUrl} target="_blank" rel="noopener noreferrer"
                  className="py-3 text-sm text-[#d3bb73] underline underline-offset-4">
                  Otwórz dokładną pinezkę w Mapach Google
                </a>
              </div>
            </div>
          </div>

          {formCategory === 'team_join' ? <ContactForm category="team_join" /> : (
            <div className="animate-[fadeInRight_0.8s_ease-out]">
              <div className="mb-6">
                <h3 className="mb-2 text-2xl font-light text-[#e5e4e2]">Zapytaj o termin i orientacyjny koszt</h3>
                <p className="text-sm text-[#e5e4e2]/70">Trzy krótkie kroki. Nie musisz znać wszystkich szczegółów.</p>
              </div>
              <InquiryWizard section="home-contact" />
            </div>
          )}
        </div>
      </div>


      <style>{`
        @keyframes fadeIn {
          from {
            opacity: 0;
          }
          to {
            opacity: 1;
          }
        }

        @keyframes scaleIn {
          from {
            transform: scaleX(0);
          }
          to {
            transform: scaleX(1);
          }
        }

        @keyframes fadeInLeft {
          from {
            opacity: 0;
            transform: translateX(-30px);
          }
          to {
            opacity: 1;
            transform: translateX(0);
          }
        }

        @keyframes fadeInRight {
          from {
            opacity: 0;
            transform: translateX(30px);
          }
          to {
            opacity: 1;
            transform: translateX(0);
          }
        }
      `}</style>
    </section>
  );
}
