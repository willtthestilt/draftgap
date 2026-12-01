import { Component, onMount } from "solid-js";
import { check } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { useMedia } from "../../hooks/useMedia";
import { createUpdateAvailableToast } from "../../utils/toast";

// The update feed is the one of the original app, updating would replace this copy with it
const UPDATES_ENABLED = false;

export const UpdateDialog: Component = () => {
    const { isDesktop } = useMedia();

    onMount(async () => {
        if (!isDesktop || !UPDATES_ENABLED) return;

        const update = await check();
        if (!update) return;

        console.log("Update available:", update);
        createUpdateAvailableToast(async () => {
            await update.downloadAndInstall();
            await relaunch();
        });
    });

    return null;
};
