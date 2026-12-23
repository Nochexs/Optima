// Windows release derlemesinde konsol penceresini gizle
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    optima_setup_lib::run()
}
