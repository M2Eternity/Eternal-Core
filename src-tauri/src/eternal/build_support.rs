// Included by build.rs in place of `tauri_build::build()`: the same build, plus the permissions of
// Core's "eternal" plugin (src/eternal/mod.rs). Keep this command list in step with generate_handler! in mod.rs.
tauri_build::try_build(
    tauri_build::Attributes::new().plugin(
        "eternal",
        tauri_build::InlinedPlugin::new()
            .commands(&[
                "hltb_lookup", "steam_controller_state", "steam_controller_start_steam",
                "steam_wishlist", "steam_store_open", "itad_prices", "secret_set", "secret_status",
                "romm_platforms", "romm_download", "romm_progress", "romm_folder",
                "direct_download_add", "direct_download_jobs", "direct_download_action",
                "romm_games", "romm_install", "romm_installs", "romm_cancel", "romm_clear_finished",
                "livetv_load", "livetv_programmes",
            ])
            .default_permission(tauri_build::DefaultPermissionRule::AllowAllCommands),
    ),
)
.expect("failed to run the Tauri build script")
