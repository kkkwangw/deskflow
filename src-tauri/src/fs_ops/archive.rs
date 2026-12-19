use std::fs::File;
use std::io::Read;
use std::path::Path;

use flate2::read::GzDecoder;
use serde::Serialize;

use crate::error::{AppError, AppResult};

const MAX_ARCHIVE_ENTRIES: usize = 5000;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveEntry {
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub compressed_size: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveListResult {
    pub format: String,
    pub total_entries: usize,
    pub total_size: u64,
    pub truncated: bool,
    pub note: Option<String>,
    pub entries: Vec<ArchiveEntry>,
}

pub fn list_archive(path: &Path) -> AppResult<ArchiveListResult> {
    if !path.is_file() {
        return Err(AppError::NotFound("压缩包文件不存在".into()));
    }
    let name_lower = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_lowercase();
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();

    if name_lower.ends_with(".tar.gz") || ext == "tgz" {
        return list_tar_gz(path);
    }

    match ext.as_str() {
        "zip" | "docx" | "xlsx" | "pptx" => list_zip(path),
        "tar" => list_tar(path),
        "gz" => list_gz_single(path),
        "7z" => list_7z(path),
        "rar" => list_rar(path),
        _ => Err(AppError::InvalidInput(format!("暂不支持该压缩格式: .{ext}"))),
    }
}

fn list_zip(path: &Path) -> AppResult<ArchiveListResult> {
    let file = File::open(path)?;
    let mut archive = zip::ZipArchive::new(file)?;
    let total_entries = archive.len();
    let mut entries = Vec::with_capacity(total_entries.min(MAX_ARCHIVE_ENTRIES));
    let mut total_size = 0u64;

    for i in 0..total_entries {
        if let Ok(item) = archive.by_index(i) {
            let size = item.size();
            let is_dir = item.is_dir();
            if !is_dir {
                total_size = total_size.saturating_add(size);
            }
            if entries.len() < MAX_ARCHIVE_ENTRIES {
                entries.push(ArchiveEntry {
                    path: item.name().replace('\\', "/"),
                    is_dir,
                    size,
                    compressed_size: Some(item.compressed_size()),
                });
            }
        }
    }

    Ok(ArchiveListResult {
        format: "ZIP".into(),
        total_entries,
        total_size,
        truncated: total_entries > MAX_ARCHIVE_ENTRIES,
        note: None,
        entries,
    })
}

fn list_tar(path: &Path) -> AppResult<ArchiveListResult> {
    let file = File::open(path)?;
    read_tar_reader(file, "TAR")
}

fn list_tar_gz(path: &Path) -> AppResult<ArchiveListResult> {
    let file = File::open(path)?;
    let gz = GzDecoder::new(file);
    read_tar_reader(gz, "TAR.GZ")
}

fn read_tar_reader<R: Read>(reader: R, format: &str) -> AppResult<ArchiveListResult> {
    let mut archive = tar::Archive::new(reader);
    let mut entries = Vec::new();
    let mut total_entries = 0usize;
    let mut total_size = 0u64;

    let raw_entries = archive
        .entries()
        .map_err(|e| AppError::Other(format!("读取 {format} 失败: {e}")))?;

    for item in raw_entries.flatten() {
        let entry_path = item
            .path()
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();
        if entry_path.is_empty() {
            continue;
        }
        let header = item.header();
        let is_dir = header.entry_type().is_dir();
        let size = header.size().unwrap_or(0);
        total_entries += 1;
        if !is_dir {
            total_size = total_size.saturating_add(size);
        }
        if entries.len() < MAX_ARCHIVE_ENTRIES {
            entries.push(ArchiveEntry {
                path: entry_path,
                is_dir,
                size,
                compressed_size: None,
            });
        }
    }

    Ok(ArchiveListResult {
        format: format.into(),
        total_entries,
        total_size,
        truncated: total_entries > MAX_ARCHIVE_ENTRIES,
        note: None,
        entries,
    })
}

fn list_gz_single(path: &Path) -> AppResult<ArchiveListResult> {
    let file = File::open(path)?;
    let compressed = file.metadata().map(|m| m.len()).ok();
    let gz = GzDecoder::new(file);
    let inner_name = gz
        .header()
        .and_then(|h| h.filename())
        .map(|b| String::from_utf8_lossy(b).to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            path.file_stem()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| "content".into())
        });

    Ok(ArchiveListResult {
        format: "GZIP".into(),
        total_entries: 1,
        total_size: compressed.unwrap_or(0),
        truncated: false,
        note: Some("GZIP 单文件流仅展示文件名与压缩大小".into()),
        entries: vec![ArchiveEntry {
            path: inner_name,
            is_dir: false,
            size: compressed.unwrap_or(0),
            compressed_size: compressed,
        }],
    })
}

fn list_7z(path: &Path) -> AppResult<ArchiveListResult> {
    let mut reader = sevenz_rust::SevenZReader::open(path, sevenz_rust::Password::empty())
        .map_err(|e| AppError::Other(format!("读取 7Z 失败（可能已加密或文件损坏）: {e}")))?;

    let mut entries = Vec::new();
    let mut total_entries = 0usize;
    let mut total_size = 0u64;

    reader
        .for_each_entries(|entry, _| {
            let name = entry.name().replace('\\', "/");
            if !name.is_empty() {
                let is_dir = entry.is_directory();
                let size = entry.size();
                total_entries += 1;
                if !is_dir {
                    total_size = total_size.saturating_add(size);
                }
                if entries.len() < MAX_ARCHIVE_ENTRIES {
                    entries.push(ArchiveEntry {
                        path: name,
                        is_dir,
                        size,
                        compressed_size: None,
                    });
                }
            }
            Ok(true)
        })
        .map_err(|e| AppError::Other(format!("遍历 7Z 目录失败: {e}")))?;

    Ok(ArchiveListResult {
        format: "7Z".into(),
        total_entries,
        total_size,
        truncated: total_entries > MAX_ARCHIVE_ENTRIES,
        note: None,
        entries,
    })
}

fn list_rar(path: &Path) -> AppResult<ArchiveListResult> {
    let mut file = File::open(path)?;
    let file_len = file.metadata()?.len();
    let read_cap = file_len.min(32 * 1024 * 1024) as usize;
    let mut data = vec![0u8; read_cap];
    let n = file.read(&mut data)?;
    data.truncate(n);

    // RAR5 signature: 52 61 72 21 1A 07 01 00
    if data.starts_with(b"Rar!\x1a\x07\x01\x00") {
        return parse_rar5_headers(&data);
    }
    // RAR4 signature: 52 61 72 21 1A 07 00
    if data.starts_with(b"Rar!\x1a\x07\x00") {
        return parse_rar4_headers(&data);
    }

    Err(AppError::InvalidInput("文件不是有效的 RAR 压缩包".into()))
}

fn read_vint(buf: &[u8], pos: &mut usize) -> Option<u64> {
    let mut val = 0u64;
    let mut shift = 0u32;
    loop {
        if *pos >= buf.len() || shift > 63 {
            return None;
        }
        let b = buf[*pos];
        *pos += 1;
        val |= ((b & 0x7f) as u64) << shift;
        if (b & 0x80) == 0 {
            return Some(val);
        }
        shift += 7;
    }
}

fn parse_rar5_headers(data: &[u8]) -> AppResult<ArchiveListResult> {
    let mut pos = 8usize;
    let mut entries = Vec::new();
    let mut total_entries = 0usize;
    let mut total_size = 0u64;
    let mut note: Option<String> = None;

    while pos + 5 <= data.len() {
        pos += 4; // CRC32
        let Some(hdr_size) = read_vint(data, &mut pos) else {
            break;
        };
        let hdr_start = pos;
        let hdr_end = hdr_start.saturating_add(hdr_size as usize);
        if hdr_end > data.len() {
            break;
        }

        let mut cur = hdr_start;
        let Some(hdr_type) = read_vint(data, &mut cur) else {
            break;
        };
        let Some(hdr_flags) = read_vint(data, &mut cur) else {
            break;
        };

        let extra_area_size = if hdr_flags & 0x01 != 0 {
            read_vint(data, &mut cur).unwrap_or(0)
        } else {
            0
        };
        let data_area_size = if hdr_flags & 0x02 != 0 {
            read_vint(data, &mut cur).unwrap_or(0)
        } else {
            0
        };

        if hdr_type == 4 {
            // Encrypted archive headers
            note = Some("该 RAR5 压缩包启用了文件头加密，无法免密码查看目录".into());
            break;
        }

        if hdr_type == 2 && cur < hdr_end {
            // File header
            if let Some(file_flags) = read_vint(data, &mut cur) {
                let is_dir = (file_flags & 0x01) != 0;
                let unpacked_size = read_vint(data, &mut cur).unwrap_or(0);
                let _attrs = read_vint(data, &mut cur);
                if file_flags & 0x02 != 0 {
                    cur = cur.saturating_add(4); // mtime
                }
                if file_flags & 0x04 != 0 {
                    cur = cur.saturating_add(4); // data crc32
                }
                let _comp_info = read_vint(data, &mut cur);
                let _host_os = read_vint(data, &mut cur);
                if let Some(name_len) = read_vint(data, &mut cur) {
                    let nl = name_len as usize;
                    if cur + nl <= hdr_end {
                        let name = String::from_utf8_lossy(&data[cur..cur + nl])
                            .replace('\\', "/");
                        total_entries += 1;
                        if !is_dir {
                            total_size = total_size.saturating_add(unpacked_size);
                        }
                        if entries.len() < MAX_ARCHIVE_ENTRIES {
                            entries.push(ArchiveEntry {
                                path: name,
                                is_dir,
                                size: unpacked_size,
                                compressed_size: if data_area_size > 0 {
                                    Some(data_area_size)
                                } else {
                                    None
                                },
                            });
                        }
                    }
                }
            }
        }

        let _ = extra_area_size;
        let next_pos = hdr_end.saturating_add(data_area_size as usize);
        if next_pos <= pos {
            break;
        }
        pos = next_pos;
        if hdr_type == 5 {
            break; // End of archive
        }
    }

    Ok(ArchiveListResult {
        format: "RAR5".into(),
        total_entries,
        total_size,
        truncated: total_entries > MAX_ARCHIVE_ENTRIES,
        note,
        entries,
    })
}

fn parse_rar4_headers(data: &[u8]) -> AppResult<ArchiveListResult> {
    let mut pos = 7usize;
    let mut entries = Vec::new();
    let mut total_entries = 0usize;
    let mut total_size = 0u64;
    let mut note: Option<String> = None;

    while pos + 7 <= data.len() {
        let hdr_type = data[pos + 2];
        let hdr_flags = u16::from_le_bytes([data[pos + 3], data[pos + 4]]);
        let hdr_size = u16::from_le_bytes([data[pos + 5], data[pos + 6]]) as usize;
        if hdr_size < 7 || pos + hdr_size > data.len() {
            break;
        }

        if hdr_type == 0x73 && (hdr_flags & 0x0080) != 0 {
            note = Some("该 RAR4 压缩包启用了文件头加密，无法免密码查看目录".into());
            break;
        }

        let mut add_size = 0u64;
        if (hdr_flags & 0x8000) != 0 && pos + 11 <= data.len() {
            add_size = u32::from_le_bytes([
                data[pos + 7],
                data[pos + 8],
                data[pos + 9],
                data[pos + 10],
            ]) as u64;
        }

        if hdr_type == 0x74 && pos + 32 <= data.len() {
            let pack_low = u32::from_le_bytes([
                data[pos + 7],
                data[pos + 8],
                data[pos + 9],
                data[pos + 10],
            ]) as u64;
            let unp_low = u32::from_le_bytes([
                data[pos + 11],
                data[pos + 12],
                data[pos + 13],
                data[pos + 14],
            ]) as u64;
            let name_size = u16::from_le_bytes([data[pos + 26], data[pos + 27]]) as usize;
            let mut offset = pos + 32;
            let mut pack_size = pack_low;
            let mut unp_size = unp_low;

            if (hdr_flags & 0x0100) != 0 && offset + 8 <= data.len() {
                let pack_high = u32::from_le_bytes([
                    data[offset],
                    data[offset + 1],
                    data[offset + 2],
                    data[offset + 3],
                ]) as u64;
                let unp_high = u32::from_le_bytes([
                    data[offset + 4],
                    data[offset + 5],
                    data[offset + 6],
                    data[offset + 7],
                ]) as u64;
                pack_size |= pack_high << 32;
                unp_size |= unp_high << 32;
                offset += 8;
            }
            add_size = pack_size;

            let is_dir = (hdr_flags & 0x00E0) == 0x00E0;
            if offset + name_size <= pos + hdr_size {
                let raw_name = &data[offset..offset + name_size];
                let name = if (hdr_flags & 0x0200) != 0 {
                    // Unicode-encoded RAR4 name: take ASCII portion before NUL if present
                    let nul = raw_name.iter().position(|&b| b == 0).unwrap_or(raw_name.len());
                    String::from_utf8_lossy(&raw_name[..nul]).replace('\\', "/")
                } else {
                    String::from_utf8_lossy(raw_name).replace('\\', "/")
                };
                if !name.is_empty() {
                    total_entries += 1;
                    if !is_dir {
                        total_size = total_size.saturating_add(unp_size);
                    }
                    if entries.len() < MAX_ARCHIVE_ENTRIES {
                        entries.push(ArchiveEntry {
                            path: name,
                            is_dir,
                            size: unp_size,
                            compressed_size: Some(pack_size),
                        });
                    }
                }
            }
        }

        if hdr_type == 0x7b {
            break;
        }
        let next = pos.saturating_add(hdr_size).saturating_add(add_size as usize);
        if next <= pos {
            break;
        }
        pos = next;
    }

    Ok(ArchiveListResult {
        format: "RAR4".into(),
        total_entries,
        total_size,
        truncated: total_entries > MAX_ARCHIVE_ENTRIES,
        note,
        entries,
    })
}
