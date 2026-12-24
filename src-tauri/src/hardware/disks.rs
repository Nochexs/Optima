// Bağlı disklerin kapasite, kullanım ve NVMe SSD ayrımıyla toplanması
use super::types::DiskInfo;
use sysinfo::{DiskKind, Disks};

/// Win32 IOCTL_STORAGE_QUERY_PROPERTY ile sürücünün NVMe olup olmadığını tespit eder
/// (yönetici izni ve PowerShell gerekmez)
#[cfg(target_os = "windows")]
pub(crate) fn is_nvme_mount_point(mount_point: &str) -> bool {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};

    // \\.\C: formatına dönüştür
    let trimmed = mount_point.trim_end_matches('\\');
    if trimmed.len() != 2 || !trimmed.ends_with(':') {
        return false;
    }
    let device_path = format!(r"\\.\{trimmed}");
    let wide: Vec<u16> = OsStr::new(&device_path)
        .encode_wide()
        .chain(Some(0))
        .collect();

    const FILE_SHARE_READ: u32 = 0x0000_0001;
    const FILE_SHARE_WRITE: u32 = 0x0000_0002;
    const OPEN_EXISTING: u32 = 3;
    const IOCTL_STORAGE_QUERY_PROPERTY: u32 = 0x002D_1400;
    const BUS_TYPE_NVME: u8 = 17;

    #[repr(C)]
    struct StoragePropertyQuery {
        property_id: u32, // 0 = StorageDeviceProperty
        query_type: u32,  // 0 = PropertyStandardQuery
        additional_parameters: [u8; 1],
    }

    extern "system" {
        fn CreateFileW(
            lp_file_name: *const u16,
            dw_desired_access: u32,
            dw_share_mode: u32,
            lp_security_attributes: *const std::ffi::c_void,
            dw_creation_disposition: u32,
            dw_flags_and_attributes: u32,
            h_template_file: *mut std::ffi::c_void,
        ) -> *mut std::ffi::c_void;

        fn DeviceIoControl(
            h_device: *mut std::ffi::c_void,
            dw_io_control_code: u32,
            lp_in_buffer: *const std::ffi::c_void,
            n_in_buffer_size: u32,
            lp_out_buffer: *mut std::ffi::c_void,
            n_out_buffer_size: u32,
            lp_bytes_returned: *mut u32,
            lp_overlapped: *mut std::ffi::c_void,
        ) -> i32;
    }

    unsafe {
        let handle = CreateFileW(
            wide.as_ptr(),
            0,
            FILE_SHARE_READ | FILE_SHARE_WRITE,
            std::ptr::null(),
            OPEN_EXISTING,
            0,
            std::ptr::null_mut(),
        );
        if handle == INVALID_HANDLE_VALUE || handle.is_null() {
            return false;
        }

        let query = StoragePropertyQuery {
            property_id: 0,
            query_type: 0,
            additional_parameters: [0],
        };
        let mut out_buf = [0u8; 512];
        let mut returned: u32 = 0;

        let ok = DeviceIoControl(
            handle,
            IOCTL_STORAGE_QUERY_PROPERTY,
            &query as *const _ as *const std::ffi::c_void,
            std::mem::size_of::<StoragePropertyQuery>() as u32,
            out_buf.as_mut_ptr() as *mut std::ffi::c_void,
            out_buf.len() as u32,
            &mut returned,
            std::ptr::null_mut(),
        );
        let _ = CloseHandle(handle);

        // STORAGE_DEVICE_DESCRIPTOR içinde BusType alanı offset 28'dedir (4 byte u32)
        if ok != 0 && returned >= 32 {
            return out_buf[28] == BUS_TYPE_NVME;
        }
        false
    }
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn is_nvme_mount_point(_mount_point: &str) -> bool {
    false
}

/// Bağlı disklerin kapasite ve kullanım özetini doğrudan sysinfo ile toplar (NVMe SSD ayrımıyla)
pub(super) fn collect_disks() -> Vec<DiskInfo> {
    let disks = Disks::new_with_refreshed_list();
    let bytes_per_gb = 1024.0 * 1024.0 * 1024.0;

    let mut list: Vec<DiskInfo> = disks
        .list()
        .iter()
        .map(|disk| {
            let total_gb = (disk.total_space() as f64 / bytes_per_gb * 10.0).round() / 10.0;
            let available_gb =
                (disk.available_space() as f64 / bytes_per_gb * 10.0).round() / 10.0;
            let used_percent = if total_gb > 0.0 {
                (((total_gb - available_gb) / total_gb) * 100.0) as f32
            } else {
                0.0
            };

            let mount_point = disk.mount_point().to_string_lossy().to_string();
            let kind = if is_nvme_mount_point(&mount_point) {
                "NVMe SSD"
            } else {
                match disk.kind() {
                    DiskKind::SSD => "SSD",
                    DiskKind::HDD => "HDD",
                    DiskKind::Unknown(_) => "Diğer",
                }
            }
            .to_string();

            DiskInfo {
                name: disk.name().to_string_lossy().to_string(),
                mount_point,
                file_system: disk.file_system().to_string_lossy().to_string(),
                kind,
                total_gb,
                available_gb,
                used_percent,
            }
        })
        .collect();

    // C:\ her zaman en başta, ardından kalan sürücüler alfabetik sırada
    list.sort_by(|a, b| {
        let a_is_c = a.mount_point.to_ascii_uppercase().starts_with("C:");
        let b_is_c = b.mount_point.to_ascii_uppercase().starts_with("C:");
        match (a_is_c, b_is_c) {
            (true, false) => std::cmp::Ordering::Less,
            (false, true) => std::cmp::Ordering::Greater,
            _ => a
                .mount_point
                .to_ascii_uppercase()
                .cmp(&b.mount_point.to_ascii_uppercase()),
        }
    });

    list
}
