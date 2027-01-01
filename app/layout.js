import "./globals.css";
import stamp from "../generated/wt-build.json";
import BuildChecker from "../components/BuildChecker";
import ServiceWorkerRegister from "../components/ServiceWorkerRegister";

// The installed app and public site always receive a fresh document.
export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata = {
  title: "WorkTeams",
  description: "Simple workforce and operations management for small businesses.",
  manifest: "/manifest.json",
  themeColor: "#2563eb",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "WorkTeams" },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" data-wt-build={stamp.build || "development"}>
      <body>
        <BuildChecker build={stamp.build} />
        <ServiceWorkerRegister build={stamp.build} />
        {children}
      </body>
    </html>
  );
}
