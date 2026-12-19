// Included by build.rs in place of `tauri_build::build()`: the same build, plus the permissions of
// Core's "eternal" plugin (src/eternal/mod.rs). Keep this command list in step with mod.rs COMMANDS.
tauri_build::try_build(
    tauri_build::Attributes::new().plugin(
        "eternal",
        tauri_build::InlinedPlugin::new()
            .commands(&["hltb_lookup"])
            .default_permission(tauri_build::DefaultPermissionRule::AllowAllCommands),
    ),
)
.expect("failed to run the Tauri build script")
