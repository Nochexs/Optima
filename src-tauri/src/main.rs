// Konsol penceresini Windows release derlemesinde gizle
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    optima_lib::run()
}
