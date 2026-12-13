import { createBrowserRouter } from "react-router-dom";
import { AppLayout } from "@/app/layout/AppLayout";
import { DashboardPage } from "@/features/dashboard";
import { GalleryPage, WallpaperDetail } from "@/features/gallery";
import { TagsPage, TagDetailPage } from "@/features/tags";
import { UploadPage } from "@/features/upload";
import { TriagePage } from "@/features/queue";
import { SettingsPage } from "@/features/settings";
import { AutomationPage } from "@/features/automation";

export const router = createBrowserRouter([
  {
    path: "/",
    element: <AppLayout />,
    children: [
      { index: true, element: <DashboardPage /> },
      { path: "gallery", element: <GalleryPage /> },
      { path: "gallery/:id", element: <WallpaperDetail /> },
      { path: "tags", element: <TagsPage /> },
      { path: "tags/:id", element: <TagDetailPage /> },
      { path: "upload", element: <UploadPage /> },
      { path: "automations", element: <AutomationPage /> },
      { path: "queue", element: <TriagePage /> },
      { path: "inbox", element: <TriagePage /> },
      { path: "settings", element: <SettingsPage /> },
    ],
  },
]);
