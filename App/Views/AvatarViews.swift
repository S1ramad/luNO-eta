import SwiftUI
import LunetaCore

/// Las partes de la cara, dibujadas en un cuadro de 100 por 100. Los trazos usan solo M, L, C y Z, como en un SVG.
enum FaceParts {
/// Un trazo con su color. Sin grosor va relleno.
    struct Layer {
        let path: Path, color: Color, line: Double
        init(_ d: String, _ c: UInt32, _ line: Double = 0) { path = FaceParts.path(d); color = FaceParts.color(c); self.line = line }
    }
    struct Piece: Identifiable { let id: String, name: String, layers: [Layer] }

    /// Los primeros seis salen en Hombre y los demás en Mujer; cualquiera puede usar cualquiera.
    static let men = 6
    static let hairNames = ["Calvo", "Rapado", "Corto", "Copete", "Rizado", "Afro", "Lacio largo", "Ondulado", "Fleco", "Coleta", "Chongo", "Rizado largo"]
    // Las dos listas van separadas a propósito: con los trazos juntos en una estructura, el compilador al optimizar usaba el de atrás en los dos lados
    private static let backData = [
        "",
        "",
        "",
        "",
        "",
        "M22 33C22 17.54 34.54 5 50 5C65.46 5 78 17.54 78 33C78 48.46 65.46 61 50 61C34.54 61 22 48.46 22 33Z",
        "M26 44C22 21 36 11 50 11C64 11 78 21 74 44L77 84C70 88 63 87 60 84L40 84C37 87 30 88 23 84Z",
        "M27 40C24 20 37 11 50 11C63 11 76 20 73 40C79 46 74 52 78 58C82 64 75 69 79 76C80 86 66 88 61 82L39 82C34 88 20 86 21 76C25 69 18 64 22 58C26 52 21 46 27 40Z",
        "M26 44C22 21 36 11 50 11C64 11 78 21 74 44L76 64C74 71 65 71 63 66L37 66C35 71 26 71 24 64Z",
        "M62 18C80 12 90 30 86 50C85 62 80 72 75 74C78 62 74 50 72 42C70 32 66 26 60 24Z",
        "M40 11C40 5.48 44.48 1 50 1C55.52 1 60 5.48 60 11C60 16.52 55.52 21 50 21C44.48 21 40 16.52 40 11Z",
        "M19 34C19 28.48 23.48 24 29 24C34.52 24 39 28.48 39 34C39 39.52 34.52 44 29 44C23.48 44 19 39.52 19 34ZM15.5 46C15.5 40.75 19.75 36.5 25 36.5C30.25 36.5 34.5 40.75 34.5 46C34.5 51.25 30.25 55.5 25 55.5C19.75 55.5 15.5 51.25 15.5 46ZM14.5 58C14.5 52.75 18.75 48.5 24 48.5C29.25 48.5 33.5 52.75 33.5 58C33.5 63.25 29.25 67.5 24 67.5C18.75 67.5 14.5 63.25 14.5 58ZM17.5 70C17.5 64.75 21.75 60.5 27 60.5C32.25 60.5 36.5 64.75 36.5 70C36.5 75.25 32.25 79.5 27 79.5C21.75 79.5 17.5 75.25 17.5 70ZM27 78C27 73.58 30.58 70 35 70C39.42 70 43 73.58 43 78C43 82.42 39.42 86 35 86C30.58 86 27 82.42 27 78ZM61 34C61 28.48 65.48 24 71 24C76.52 24 81 28.48 81 34C81 39.52 76.52 44 71 44C65.48 44 61 39.52 61 34ZM65.5 46C65.5 40.75 69.75 36.5 75 36.5C80.25 36.5 84.5 40.75 84.5 46C84.5 51.25 80.25 55.5 75 55.5C69.75 55.5 65.5 51.25 65.5 46ZM66.5 58C66.5 52.75 70.75 48.5 76 48.5C81.25 48.5 85.5 52.75 85.5 58C85.5 63.25 81.25 67.5 76 67.5C70.75 67.5 66.5 63.25 66.5 58ZM63.5 70C63.5 64.75 67.75 60.5 73 60.5C78.25 60.5 82.5 64.75 82.5 70C82.5 75.25 78.25 79.5 73 79.5C67.75 79.5 63.5 75.25 63.5 70ZM57 78C57 73.58 60.58 70 65 70C69.42 70 73 73.58 73 78C73 82.42 69.42 86 65 86C60.58 86 57 82.42 57 78ZM26 23C26 16.92 30.92 12 37 12C43.08 12 48 16.92 48 23C48 29.08 43.08 34 37 34C30.92 34 26 29.08 26 23ZM38 18C38 11.37 43.37 6 50 6C56.63 6 62 11.37 62 18C62 24.63 56.63 30 50 30C43.37 30 38 24.63 38 18ZM52 23C52 16.92 56.92 12 63 12C69.08 12 74 16.92 74 23C74 29.08 69.08 34 63 34C56.92 34 52 29.08 52 23Z",
    ]
    private static let frontData = [
        "",
        "M29.5 43C28.5 27 38 20 50 20C62 20 71.5 27 70.5 43C69 35 64 30 58 29C52 28 48 28 42 29C36 30 31 35 29.5 43Z",
        "M28.5 47C24.5 28 34 14 51 14C67 14 76 28 71.5 47C71 41 70 37 67 33C57 35 47 32 40.5 26C39 32 34 35 31 38C29.5 41 29 44 28.5 47Z",
        "M29 46C26 36 28 28 32 24C32 14 46 8 60 11C73 11 76 26 71 46C70.5 40 69 35 65 32C56 34 44 33 36 29C32 33 30 39 29 46Z",
        "M26 33C26 29.13 29.13 26 33 26C36.87 26 40 29.13 40 33C40 36.87 36.87 40 33 40C29.13 40 26 36.87 26 33ZM29 24C29 19.58 32.58 16 37 16C41.42 16 45 19.58 45 24C45 28.42 41.42 32 37 32C32.58 32 29 28.42 29 24ZM37.5 18.5C37.5 13.81 41.31 10 46 10C50.69 10 54.5 13.81 54.5 18.5C54.5 23.19 50.69 27 46 27C41.31 27 37.5 23.19 37.5 18.5ZM47.5 18.5C47.5 13.81 51.31 10 56 10C60.69 10 64.5 13.81 64.5 18.5C64.5 23.19 60.69 27 56 27C51.31 27 47.5 23.19 47.5 18.5ZM56 24C56 19.58 59.58 16 64 16C68.42 16 72 19.58 72 24C72 28.42 68.42 32 64 32C59.58 32 56 28.42 56 24ZM61.5 33C61.5 29.41 64.41 26.5 68 26.5C71.59 26.5 74.5 29.41 74.5 33C74.5 36.59 71.59 39.5 68 39.5C64.41 39.5 61.5 36.59 61.5 33ZM42 25C42 20.58 45.58 17 50 17C54.42 17 58 20.58 58 25C58 29.42 54.42 33 50 33C45.58 33 42 29.42 42 25ZM35.5 27C35.5 23.41 38.41 20.5 42 20.5C45.59 20.5 48.5 23.41 48.5 27C48.5 30.59 45.59 33.5 42 33.5C38.41 33.5 35.5 30.59 35.5 27ZM51.5 27C51.5 23.41 54.41 20.5 58 20.5C61.59 20.5 64.5 23.41 64.5 27C64.5 30.59 61.59 33.5 58 33.5C54.41 33.5 51.5 30.59 51.5 27ZM26.5 41C26.5 38.79 28.29 37 30.5 37C32.71 37 34.5 38.79 34.5 41C34.5 43.21 32.71 45 30.5 45C28.29 45 26.5 43.21 26.5 41ZM66.2 41C66.2 38.90 67.90 37.2 70 37.2C72.10 37.2 73.8 38.90 73.8 41C73.8 43.10 72.10 44.8 70 44.8C67.90 44.8 66.2 43.10 66.2 41Z",
        "M29.5 45C28 30 37 21 50 21C63 21 72 30 70.5 45C69 37 65 33 60 31C54 29 46 29 40 31C35 33 31 37 29.5 45Z",
        "M28.5 50C25 30 37 17 50 17C63 17 75 30 71.5 50C70 41 60 35 52 24C46 35 32 40 28.5 50Z",
        "M28.5 49C25 29 37 17 50 17C64 17 75 29 71.5 49C71 40 64 36 60 25C52 34 34 36 28.5 49Z",
        "M28.5 48C25.5 28 37 16 50 16C63 16 74.5 28 71.5 48C71 44 70 41 68.5 39C57 42 43 42 31.5 39C30 41 29 44 28.5 48Z",
        "M29 46C26 27 36 15 50 15C64 15 74 27 71 46C70 38 66 32 60 28C53 25 40 27 35 33C31 37 30 41 29 46Z",
        "M29 46C26 27 36 16 50 16C64 16 74 27 71 46C70 38 65 31 57 27C52 25 48 25 43 27C35 31 30 38 29 46Z",
        "M29.5 29C29.5 25.41 32.41 22.5 36 22.5C39.59 22.5 42.5 25.41 42.5 29C42.5 32.59 39.59 35.5 36 35.5C32.41 35.5 29.5 32.59 29.5 29ZM35.5 24C35.5 19.86 38.86 16.5 43 16.5C47.14 16.5 50.5 19.86 50.5 24C50.5 28.14 47.14 31.5 43 31.5C38.86 31.5 35.5 28.14 35.5 24ZM44 22.5C44 18.08 47.58 14.5 52 14.5C56.42 14.5 60 18.08 60 22.5C60 26.92 56.42 30.5 52 30.5C47.58 30.5 44 26.92 44 22.5ZM54 25C54 21.13 57.13 18 61 18C64.87 18 68 21.13 68 25C68 28.87 64.87 32 61 32C57.13 32 54 28.87 54 25ZM60.5 31C60.5 27.96 62.96 25.5 66 25.5C69.04 25.5 71.5 27.96 71.5 31C71.5 34.04 69.04 36.5 66 36.5C62.96 36.5 60.5 34.04 60.5 31ZM27 37C27 34.51 29.01 32.5 31.5 32.5C33.99 32.5 36 34.51 36 37C36 39.49 33.99 41.5 31.5 41.5C29.01 41.5 27 39.49 27 37ZM65.7 38C65.7 35.90 67.40 34.2 69.5 34.2C71.60 34.2 73.3 35.90 73.3 38C73.3 40.10 71.60 41.8 69.5 41.8C67.40 41.8 65.7 40.10 65.7 38Z",
    ]
    static let backs = draw(backData)
    static let fronts = draw(frontData)
    private static func draw(_ l: [String]) -> [Path] { var o: [Path] = []; for d in l { o.append(path(d)) }; return o }

    static let wear: [Piece] = [
        .init(id: "lentes", name: "Lentes", layers: [.init("M33.9 48.6C33.9 44.51 37.21 41.2 41.3 41.2C45.39 41.2 48.7 44.51 48.7 48.6C48.7 52.69 45.39 56 41.3 56C37.21 56 33.9 52.69 33.9 48.6ZM51.3 48.6C51.3 44.51 54.61 41.2 58.7 41.2C62.79 41.2 66.1 44.51 66.1 48.6C66.1 52.69 62.79 56 58.7 56C54.61 56 51.3 52.69 51.3 48.6Z", 0x1D1B24, 2), .init("M48.6 47.6C49.4 46.6 50.6 46.6 51.4 47.6M34 47.2L28.6 45.6M66 47.2L71.4 45.6", 0x1D1B24, 2)]),
        .init(id: "sol", name: "Lentes de sol", layers: [.init("M32.5 43.5C38 42.3 44 42.6 48.6 44C48.8 51 46.5 56 41 56C35.5 56 32.4 51.5 32.5 43.5ZM67.5 43.5C62 42.3 56 42.6 51.4 44C51.2 51 53.5 56 59 56C64.5 56 67.6 51.5 67.5 43.5Z", 0x16141B), .init("M48 45C49.3 44.2 50.7 44.2 52 45M32.8 44.4L28.4 45M67.2 44.4L71.6 45", 0x16141B, 2.2), .init("M36 46.5L39.5 46M54.5 46.5L58 46", 0x6E6A80, 1.6)]),
        .init(id: "aretes", name: "Aretes", layers: [.init("M24.7 59.6C24.7 57.78 26.18 56.3 28 56.3C29.82 56.3 31.3 57.78 31.3 59.6C31.3 61.42 29.82 62.9 28 62.9C26.18 62.9 24.7 61.42 24.7 59.6ZM68.7 59.6C68.7 57.78 70.18 56.3 72 56.3C73.82 56.3 75.3 57.78 75.3 59.6C75.3 61.42 73.82 62.9 72 62.9C70.18 62.9 68.7 61.42 68.7 59.6Z", 0xFFC83D, 1.9)]),
        .init(id: "sombrero", name: "Sombrero", layers: [.init("M32.5 35C32 17 37 9.5 44.5 11C48 12.6 52 12.6 55.5 11C63 9.5 68 17 67.5 35Z", 0xA8713F), .init("M32.4 28.5C44 25.5 56 25.5 67.6 28.5L67.5 35L32.5 35Z", 0x4A2C1A), .init("M13 34.5C26 30.5 74 30.5 87 34.5C91 36.5 85 42 76 40.6C60 37.6 40 37.6 24 40.6C15 42 9 36.5 13 34.5Z", 0x8F5C30)]),
        .init(id: "gorra", name: "Gorra", layers: [.init("M28.4 38C27.5 20 37 12 50 12C63 12 72.5 20 71.6 38Z", 0x2F62E0), .init("M50 12.5L50 34M41 14.5C37.5 20 36.5 27 36.8 35M59 14.5C62.5 20 63.5 27 63.2 35", 0x2450BC, 1.1), .init("M48.1 12C48.1 10.95 48.95 10.1 50 10.1C51.05 10.1 51.9 10.95 51.9 12C51.9 13.05 51.05 13.9 50 13.9C48.95 13.9 48.1 13.05 48.1 12Z", 0x1D3F96), .init("M26.5 38.5C34 32.5 66 32.5 73.5 38.5C76.5 41.5 72 43.5 68 42C58 38.2 42 38.2 32 42C28 43.5 23.5 41.5 26.5 38.5Z", 0x1D3F96)]),
    ]
    /// Lo que no puede ir junto: dos sombreros o dos lentes.
    static let rivals = ["lentes": "sol", "sol": "lentes", "sombrero": "gorra", "gorra": "sombrero"]
    static let rooms: [Piece] = [
        .init(id: "sala", name: "Sala", layers: [.init("M29 63L30 63C31.1 63 32 63.9 32 65L32 72C32 73.1 31.1 74 30 74L29 74C27.9 74 27 73.1 27 72L27 65C27 63.9 27.9 63 29 63ZM70 63L71 63C72.1 63 73 63.9 73 65L73 72C73 73.1 72.1 74 71 74L70 74C68.9 74 68 73.1 68 72L68 65C68 63.9 68.9 63 70 63Z", 0x6B3F22), .init("M33 33L67 33C71.97 33 76 37.03 76 42L76 52C76 56.97 71.97 61 67 61L33 61C28.03 61 24 56.97 24 52L24 42C24 37.03 28.03 33 33 33Z", 0x3F6FD8), .init("M50 37L50 52", 0x3460BE, 1.6), .init("M31 49L46.4 49C48.61 49 50.4 50.79 50.4 53L50.4 58C50.4 60.21 48.61 62 46.4 62L31 62C28.79 62 27 60.21 27 58L27 53C27 50.79 28.79 49 31 49ZM53.6 49L69 49C71.21 49 73 50.79 73 53L73 58C73 60.21 71.21 62 69 62L53.6 62C51.39 62 49.6 60.21 49.6 58L49.6 53C49.6 50.79 51.39 49 53.6 49Z", 0x5C8BF0), .init("M22.5 43L23.5 43C27.09 43 30 45.91 30 49.5L30 61.5C30 65.09 27.09 68 23.5 68L22.5 68C18.91 68 16 65.09 16 61.5L16 49.5C16 45.91 18.91 43 22.5 43ZM76.5 43L77.5 43C81.09 43 84 45.91 84 49.5L84 61.5C84 65.09 81.09 68 77.5 68L76.5 68C72.91 68 70 65.09 70 61.5L70 49.5C70 45.91 72.91 43 76.5 43Z", 0x2F58B5), .init("M27 60L73 60C74.66 60 76 61.34 76 63L76 65C76 66.66 74.66 68 73 68L27 68C25.34 68 24 66.66 24 65L24 63C24 61.34 25.34 60 27 60Z", 0x3460BE), .init("M36 41L42 41C43.66 41 45 42.34 45 44L45 49C45 50.66 43.66 52 42 52L36 52C34.34 52 33 50.66 33 49L33 44C33 42.34 34.34 41 36 41Z", 0xFFD166)]),
        .init(id: "recamara", name: "Recámara", layers: [.init("M22 66L23 66C24.1 66 25 66.9 25 68L25 76C25 77.1 24.1 78 23 78L22 78C20.9 78 20 77.1 20 76L20 68C20 66.9 20.9 66 22 66ZM77 66L78 66C79.1 66 80 66.9 80 68L80 76C80 77.1 79.1 78 78 78L77 78C75.9 78 75 77.1 75 76L75 68C75 66.9 75.9 66 77 66Z", 0x6B3F22), .init("M25 28L75 28C78.87 28 82 31.13 82 35L82 55C82 58.87 78.87 62 75 62L25 62C21.13 62 18 58.87 18 55L18 35C18 31.13 21.13 28 25 28Z", 0x8A5530), .init("M27 46L73 46C75.76 46 78 48.24 78 51L78 61C78 63.76 75.76 66 73 66L27 66C24.24 66 22 63.76 22 61L22 51C22 48.24 24.24 46 27 46Z", 0xFFFFFF), .init("M32 40L42 40C44.76 40 47 42.24 47 45L47 48C47 50.76 44.76 53 42 53L32 53C29.24 53 27 50.76 27 48L27 45C27 42.24 29.24 40 32 40ZM58 40L68 40C70.76 40 73 42.24 73 45L73 48C73 50.76 70.76 53 68 53L58 53C55.24 53 53 50.76 53 48L53 45C53 42.24 55.24 40 58 40Z", 0xF3F1FA), .init("M32 40L42 40C44.76 40 47 42.24 47 45L47 48C47 50.76 44.76 53 42 53L32 53C29.24 53 27 50.76 27 48L27 45C27 42.24 29.24 40 32 40ZM58 40L68 40C70.76 40 73 42.24 73 45L73 48C73 50.76 70.76 53 68 53L58 53C55.24 53 53 50.76 53 48L53 45C53 42.24 55.24 40 58 40Z", 0xD3CFE4, 1.2), .init("M23 53L77 53C80.31 53 83 55.69 83 59L83 67C83 70.31 80.31 73 77 73L23 73C19.69 73 17 70.31 17 67L17 59C17 55.69 19.69 53 23 53Z", 0x7B5CE6), .init("M20.5 53L79.5 53C81.43 53 83 54.57 83 56.5L83 56.5C83 58.43 81.43 60 79.5 60L20.5 60C18.57 60 17 58.43 17 56.5L17 56.5C17 54.57 18.57 53 20.5 53Z", 0xA78BFA)]),
        .init(id: "comedor", name: "Comedor", layers: [.init("M25 51C25 37.19 36.19 26 50 26C63.81 26 75 37.19 75 51C75 64.81 63.81 76 50 76C36.19 76 25 64.81 25 51Z", 0xFFFFFF), .init("M32.5 51C32.5 41.33 40.33 33.5 50 33.5C59.67 33.5 67.5 41.33 67.5 51C67.5 60.67 59.67 68.5 50 68.5C40.33 68.5 32.5 60.67 32.5 51Z", 0xE4E1EE), .init("M34.5 48C34.5 43.86 38.75 40.5 44 40.5C49.25 40.5 53.5 43.86 53.5 48C53.5 52.14 49.25 55.5 44 55.5C38.75 55.5 34.5 52.14 34.5 48Z", 0xA5532F), .init("M38.5 46C41 43.5 46 43 49 45", 0xC9764A, 1.8), .init("M53.6 45C53.6 42.57 55.57 40.6 58 40.6C60.43 40.6 62.4 42.57 62.4 45C62.4 47.43 60.43 49.4 58 49.4C55.57 49.4 53.6 47.43 53.6 45Z", 0xE5484D), .init("M56.4 53C56.4 51.01 58.01 49.4 60 49.4C61.99 49.4 63.6 51.01 63.6 53C63.6 54.99 61.99 56.6 60 56.6C58.01 56.6 56.4 54.99 56.4 53ZM50.9 57C50.9 55.01 52.51 53.4 54.5 53.4C56.49 53.4 58.1 55.01 58.1 57C58.1 58.99 56.49 60.6 54.5 60.6C52.51 60.6 50.9 58.99 50.9 57ZM57.7 59C57.7 57.45 58.95 56.2 60.5 56.2C62.05 56.2 63.3 57.45 63.3 59C63.3 60.55 62.05 61.8 60.5 61.8C58.95 61.8 57.7 60.55 57.7 59Z", 0x4CAF6D), .init("M39 59C39 57.01 41.91 55.4 45.5 55.4C49.09 55.4 52 57.01 52 59C52 60.99 49.09 62.6 45.5 62.6C41.91 62.6 39 60.99 39 59Z", 0xFFD166), .init("M17 30L17 39C17 43 23 43 23 39L23 30M20 30L20 72", 0xF3F1FA, 2.4), .init("M80 72L80 30C86 34 86 48 80 52", 0xF3F1FA, 2.6)]),
        .init(id: "cocina", name: "Cocina", layers: [.init("M41 25C38 21 44 19 41 14M50 25C47 21 53 19 50 14M59 25C56 21 62 19 59 14", 0xFFFFFF, 2.4), .init("M17 43L25 43C26.66 43 28 44.34 28 46L28 46C28 47.66 26.66 49 25 49L17 49C15.34 49 14 47.66 14 46L14 46C14 44.34 15.34 43 17 43ZM75 43L83 43C84.66 43 86 44.34 86 46L86 46C86 47.66 84.66 49 83 49L75 49C73.34 49 72 47.66 72 46L72 46C72 44.34 73.34 43 75 43Z", 0x3B3846), .init("M33 38L67 38C71.97 38 76 42.03 76 47L76 65C76 69.97 71.97 74 67 74L33 74C28.03 74 24 69.97 24 65L24 47C24 42.03 28.03 38 33 38Z", 0x4B4859), .init("M28 38L72 38C74.21 38 76 39.79 76 42L76 44C76 46.21 74.21 48 72 48L28 48C25.79 48 24 46.21 24 44L24 42C24 39.79 25.79 38 28 38Z", 0x5F5B70), .init("M25.5 32L74.5 32C76.43 32 78 33.57 78 35.5L78 35.5C78 37.43 76.43 39 74.5 39L25.5 39C23.57 39 22 37.43 22 35.5L22 35.5C22 33.57 23.57 32 25.5 32Z", 0x8B87A0), .init("M48 27L52 27C53.66 27 55 28.34 55 30L55 30C55 31.66 53.66 33 52 33L48 33C46.34 33 45 31.66 45 30L45 30C45 28.34 46.34 27 48 27Z", 0x3B3846), .init("M32 53L32 64", 0x8B87A0, 2.4)]),
        .init(id: "oficina", name: "Oficina", layers: [.init("M16.5 64L83.5 64C84.88 64 86 65.12 86 66.5L86 67.5C86 68.88 84.88 70 83.5 70L16.5 70C15.12 70 14 68.88 14 67.5L14 66.5C14 65.12 15.12 64 16.5 64Z", 0x8A5530), .init("M20.5 70L22.5 70C23.33 70 24 70.67 24 71.5L24 82.5C24 83.33 23.33 84 22.5 84L20.5 84C19.67 84 19 83.33 19 82.5L19 71.5C19 70.67 19.67 70 20.5 70ZM77.5 70L79.5 70C80.33 70 81 70.67 81 71.5L81 82.5C81 83.33 80.33 84 79.5 84L77.5 84C76.67 84 76 83.33 76 82.5L76 71.5C76 70.67 76.67 70 77.5 70Z", 0x6B3F22), .init("M33.5 34L64.5 34C66.43 34 68 35.57 68 37.5L68 55.5C68 57.43 66.43 59 64.5 59L33.5 59C31.57 59 30 57.43 30 55.5L30 37.5C30 35.57 31.57 34 33.5 34Z", 0x2B2934), .init("M34.5 37L63.5 37C64.33 37 65 37.67 65 38.5L65 54.5C65 55.33 64.33 56 63.5 56L34.5 56C33.67 56 33 55.33 33 54.5L33 38.5C33 37.67 33.67 37 34.5 37Z", 0x8FC7FF), .init("M47 58L51 58C51.55 58 52 58.45 52 59L52 62C52 62.55 51.55 63 51 63L47 63C46.45 63 46 62.55 46 62L46 59C46 58.45 46.45 58 47 58Z", 0x2B2934), .init("M41.5 61.5L56.5 61.5C57.33 61.5 58 62.17 58 63L58 63C58 63.83 57.33 64.5 56.5 64.5L41.5 64.5C40.67 64.5 40 63.83 40 63L40 63C40 62.17 40.67 61.5 41.5 61.5Z", 0x3B3846), .init("M75 53L80 53C81.1 53 82 53.9 82 55L82 62C82 63.1 81.1 64 80 64L75 64C73.9 64 73 63.1 73 62L73 55C73 53.9 73.9 53 75 53Z", 0xE5484D), .init("M82 56C86 55.5 86 61 82 60.5", 0xE5484D, 1.8), .init("M38 42L50 42M38 46.5L56 46.5M38 51L46 51", 0xFFFFFF, 1.7)]),
        .init(id: "juegos", name: "Juegos", layers: [.init("M33 35L67 35C80 35 86 52 86 64C86 74 76 76 71 68L66 61L34 61L29 68C24 76 14 74 14 64C14 52 20 35 33 35Z", 0xF3F1FA), .init("M28.4 46L39.6 46C40.37 46 41 46.63 41 47.4L41 49.2C41 49.97 40.37 50.6 39.6 50.6L28.4 50.6C27.63 50.6 27 49.97 27 49.2L27 47.4C27 46.63 27.63 46 28.4 46ZM33.1 41.3L34.9 41.3C35.67 41.3 36.3 41.93 36.3 42.7L36.3 53.9C36.3 54.67 35.67 55.3 34.9 55.3L33.1 55.3C32.33 55.3 31.7 54.67 31.7 53.9L31.7 42.7C31.7 41.93 32.33 41.3 33.1 41.3Z", 0x3B3846), .init("M63.1 42.5C63.1 40.90 64.40 39.6 66 39.6C67.60 39.6 68.9 40.90 68.9 42.5C68.9 44.10 67.60 45.4 66 45.4C64.40 45.4 63.1 44.10 63.1 42.5Z", 0xFFC83D), .init("M69.1 48.3C69.1 46.70 70.40 45.4 72 45.4C73.60 45.4 74.9 46.70 74.9 48.3C74.9 49.90 73.60 51.2 72 51.2C70.40 51.2 69.1 49.90 69.1 48.3Z", 0xE5484D), .init("M57.1 48.3C57.1 46.70 58.40 45.4 60 45.4C61.60 45.4 62.9 46.70 62.9 48.3C62.9 49.90 61.60 51.2 60 51.2C58.40 51.2 57.1 49.90 57.1 48.3Z", 0x3F7FCF), .init("M63.1 54C63.1 52.40 64.40 51.1 66 51.1C67.60 51.1 68.9 52.40 68.9 54C68.9 55.60 67.60 56.9 66 56.9C64.40 56.9 63.1 55.60 63.1 54Z", 0x4CAF6D), .init("M46.3 45L47.7 45C48.42 45 49 45.58 49 46.3L49 46.3C49 47.02 48.42 47.6 47.7 47.6L46.3 47.6C45.58 47.6 45 47.02 45 46.3L45 46.3C45 45.58 45.58 45 46.3 45ZM52.3 45L53.7 45C54.42 45 55 45.58 55 46.3L55 46.3C55 47.02 54.42 47.6 53.7 47.6L52.3 47.6C51.58 47.6 51 47.02 51 46.3L51 46.3C51 45.58 51.58 45 52.3 45Z", 0xA5A1B8)]),
        .init(id: "ninos", name: "Niños", layers: [.init("M21.5 30C21.5 24.75 25.75 20.5 31 20.5C36.25 20.5 40.5 24.75 40.5 30C40.5 35.25 36.25 39.5 31 39.5C25.75 39.5 21.5 35.25 21.5 30ZM59.5 30C59.5 24.75 63.75 20.5 69 20.5C74.25 20.5 78.5 24.75 78.5 30C78.5 35.25 74.25 39.5 69 39.5C63.75 39.5 59.5 35.25 59.5 30Z", 0xA8713F), .init("M26 30C26 27.24 28.24 25 31 25C33.76 25 36 27.24 36 30C36 32.76 33.76 35 31 35C28.24 35 26 32.76 26 30ZM64 30C64 27.24 66.24 25 69 25C71.76 25 74 27.24 74 30C74 32.76 71.76 35 69 35C66.24 35 64 32.76 64 30Z", 0xE3B58A), .init("M23 49C23 35.19 35.09 24 50 24C64.91 24 77 35.19 77 49C77 62.81 64.91 74 50 74C35.09 74 23 62.81 23 49Z", 0xB9814D), .init("M37.5 58C37.5 52.48 43.1 48 50 48C56.9 48 62.5 52.48 62.5 58C62.5 63.52 56.9 68 50 68C43.1 68 37.5 63.52 37.5 58Z", 0xF1D3B2), .init("M36 45C36 43.34 37.34 42 39 42C40.66 42 42 43.34 42 45C42 46.66 40.66 48 39 48C37.34 48 36 46.66 36 45ZM58 45C58 43.34 59.34 42 61 42C62.66 42 64 43.34 64 45C64 46.66 62.66 48 61 48C59.34 48 58 46.66 58 45Z", 0x241811), .init("M45.8 53C45.8 51.34 47.68 50 50 50C52.32 50 54.2 51.34 54.2 53C54.2 54.66 52.32 56 50 56C47.68 56 45.8 54.66 45.8 53Z", 0x241811), .init("M50 56L50 59.5C48 62.5 45 62 44 60.5M50 59.5C52 62.5 55 62 56 60.5", 0x241811, 1.6)]),
        .init(id: "jardin", name: "Jardín", layers: [.init("M16 80C16 76.69 31.22 74 50 74C68.78 74 84 76.69 84 80C84 83.31 68.78 86 50 86C31.22 86 16 83.31 16 80Z", 0x3E9A5C), .init("M48 54L52 54C53.1 54 54 54.9 54 56L54 78C54 79.1 53.1 80 52 80L48 80C46.9 80 46 79.1 46 78L46 56C46 54.9 46.9 54 48 54Z", 0x6B3F22), .init("M34 30C34 21.16 41.16 14 50 14C58.84 14 66 21.16 66 30C66 38.84 58.84 46 50 46C41.16 46 34 38.84 34 30ZM22 42C22 34.82 27.82 29 35 29C42.18 29 48 34.82 48 42C48 49.18 42.18 55 35 55C27.82 55 22 49.18 22 42ZM52 42C52 34.82 57.82 29 65 29C72.18 29 78 34.82 78 42C78 49.18 72.18 55 65 55C57.82 55 52 49.18 52 42ZM36 47C36 39.27 42.27 33 50 33C57.73 33 64 39.27 64 47C64 54.73 57.73 61 50 61C42.27 61 36 54.73 36 47Z", 0x4CB56F), .init("M36.8 34C36.8 32.23 38.23 30.8 40 30.8C41.77 30.8 43.2 32.23 43.2 34C43.2 35.77 41.77 37.2 40 37.2C38.23 37.2 36.8 35.77 36.8 34ZM54.8 27C54.8 25.23 56.23 23.8 58 23.8C59.77 23.8 61.2 25.23 61.2 27C61.2 28.77 59.77 30.2 58 30.2C56.23 30.2 54.8 28.77 54.8 27ZM60.8 43C60.8 41.23 62.23 39.8 64 39.8C65.77 39.8 67.2 41.23 67.2 43C67.2 44.77 65.77 46.2 64 46.2C62.23 46.2 60.8 44.77 60.8 43ZM43.8 48C43.8 46.23 45.23 44.8 47 44.8C48.77 44.8 50.2 46.23 50.2 48C50.2 49.77 48.77 51.2 47 51.2C45.23 51.2 43.8 49.77 43.8 48ZM29.8 46C29.8 44.23 31.23 42.8 33 42.8C34.77 42.8 36.2 44.23 36.2 46C36.2 47.77 34.77 49.2 33 49.2C31.23 49.2 29.8 47.77 29.8 46Z", 0xE5484D)]),
        .init(id: "cochera", name: "Cochera", layers: [.init("M24 50L31 35C32.5 32 34 31 37 31L63 31C66 31 67.5 32 69 35L76 50Z", 0xC93A40), .init("M31 48L36 37.5C36.5 36.5 37 36 38.5 36L61.5 36C63 36 63.5 36.5 64 37.5L69 48Z", 0xBFE2FF), .init("M23 66L29 66C30.66 66 32 67.34 32 69L32 76C32 77.66 30.66 79 29 79L23 79C21.34 79 20 77.66 20 76L20 69C20 67.34 21.34 66 23 66ZM71 66L77 66C78.66 66 80 67.34 80 69L80 76C80 77.66 78.66 79 77 79L71 79C69.34 79 68 77.66 68 76L68 69C68 67.34 69.34 66 71 66Z", 0x23212B), .init("M24 47L76 47C79.87 47 83 50.13 83 54L83 64C83 67.87 79.87 71 76 71L24 71C20.13 71 17 67.87 17 64L17 54C17 50.13 20.13 47 24 47Z", 0xE5484D), .init("M22.9 57C22.9 54.46 24.96 52.4 27.5 52.4C30.04 52.4 32.1 54.46 32.1 57C32.1 59.54 30.04 61.6 27.5 61.6C24.96 61.6 22.9 59.54 22.9 57ZM67.9 57C67.9 54.46 69.96 52.4 72.5 52.4C75.04 52.4 77.1 54.46 77.1 57C77.1 59.54 75.04 61.6 72.5 61.6C69.96 61.6 67.9 59.54 67.9 57Z", 0xFFE9A8), .init("M41 54L59 54C60.66 54 62 55.34 62 57L62 59C62 60.66 60.66 62 59 62L41 62C39.34 62 38 60.66 38 59L38 57C38 55.34 39.34 54 41 54Z", 0x23212B), .init("M18.5 65L81.5 65C82.88 65 84 66.12 84 67.5L84 67.5C84 68.88 82.88 70 81.5 70L18.5 70C17.12 70 16 68.88 16 67.5L16 67.5C16 66.12 17.12 65 18.5 65Z", 0xA62C32)]),
        .init(id: "gimnasio", name: "Gimnasio", layers: [.init("M28 47L72 47C73.1 47 74 47.9 74 49L74 51C74 52.1 73.1 53 72 53L28 53C26.9 53 26 52.1 26 51L26 49C26 47.9 26.9 47 28 47Z", 0xC9C6D6), .init("M30.5 31L33.5 31C35.43 31 37 32.57 37 34.5L37 65.5C37 67.43 35.43 69 33.5 69L30.5 69C28.57 69 27 67.43 27 65.5L27 34.5C27 32.57 28.57 31 30.5 31ZM66.5 31L69.5 31C71.43 31 73 32.57 73 34.5L73 65.5C73 67.43 71.43 69 69.5 69L66.5 69C64.57 69 63 67.43 63 65.5L63 34.5C63 32.57 64.57 31 66.5 31Z", 0x2B2934), .init("M21.5 36L23.5 36C25.43 36 27 37.57 27 39.5L27 60.5C27 62.43 25.43 64 23.5 64L21.5 64C19.57 64 18 62.43 18 60.5L18 39.5C18 37.57 19.57 36 21.5 36ZM76.5 36L78.5 36C80.43 36 82 37.57 82 39.5L82 60.5C82 62.43 80.43 64 78.5 64L76.5 64C74.57 64 73 62.43 73 60.5L73 39.5C73 37.57 74.57 36 76.5 36Z", 0x4B4859), .init("M14.5 45L16.5 45C17.88 45 19 46.12 19 47.5L19 52.5C19 53.88 17.88 55 16.5 55L14.5 55C13.12 55 12 53.88 12 52.5L12 47.5C12 46.12 13.12 45 14.5 45ZM83.5 45L85.5 45C86.88 45 88 46.12 88 47.5L88 52.5C88 53.88 86.88 55 85.5 55L83.5 55C82.12 55 81 53.88 81 52.5L81 47.5C81 46.12 82.12 45 83.5 45Z", 0xC9C6D6)]),
    ]
    static let skins: [UInt32] = [0xFFDFC8, 0xF2C29B, 0xD99A6C, 0xAE7046, 0x7A4A2C, 0x4C2D1D]
    static let tones: [UInt32] = [0x17141A, 0x4A2C1D, 0x8A5530, 0xD9A85A, 0xB8482C, 0xA9ABB5, 0x8A5CF0, 0xF28AB8]
    static let toneNames = ["Negro", "Castaño oscuro", "Castaño", "Rubio", "Pelirrojo", "Canoso", "Morado", "Rosa"]
    static let eyes: [UInt32] = [0x5B3620, 0x8A5B2B, 0x4E8A4A, 0x3F7FCF, 0x7C8794, 0x1B171C]
    static let eyeNames = ["Café", "Miel", "Verde", "Azul", "Gris", "Negro"]
    static let mouths = ["Neutro", "Sonrisa", "Con dientes"]

    static let head = path("M30 45C30 29 38 22 50 22C62 22 70 29 70 45C70 61 61 73 50 73C39 73 30 61 30 45Z"), ears = path("M31 43C27 41 24.5 44 25.5 49C26.3 53 29 56 32 55ZM69 43C73 41 75.5 44 74.5 49C73.7 53 71 56 68 55Z")
    static let neck = path("M41 62L41 79C41 86 59 86 59 79L59 62Z"), shirt = path("M10 104C10 87 27 81 41 78C43 86 57 86 59 78C73 81 90 87 90 104Z")
    static let brows = path("M36.5 42C39 39.6 43 39.5 46 41.2M54 41.2C57 39.5 61 39.6 63.5 42"), nose = path("M50 50.5C49 53.5 48.3 55.2 50.8 55.8")
    static let neutral = path("M44.5 62.5C48 63.2 52 63.2 55.5 62.5"), smile = path("M42.5 60.5C45.5 66 54.5 66 57.5 60.5")
    static let mouth = path("M41.5 59.5C46 61.3 54 61.3 58.5 59.5C57.5 66.5 54.5 69 50 69C45.5 69 42.5 66.5 41.5 59.5Z")
    static let teeth = path("M42.3 59.9C46.5 61.4 53.5 61.4 57.7 59.9C57.4 61.9 57 63 56.5 63.7C52.5 64.9 47.5 64.9 43.5 63.7C43 63 42.6 61.9 42.3 59.9Z")

    static func path(_ d: String) -> Path {
        var p = Path(), n: [CGFloat] = [], op: Character = "M", number = ""
        func close() { if !number.isEmpty { n.append(CGFloat(Double(number) ?? 0)); number = "" } }
        func draw() {
            switch op {
            case "M" where n.count >= 2: p.move(to: CGPoint(x: n[0], y: n[1]))
            case "L" where n.count >= 2: p.addLine(to: CGPoint(x: n[0], y: n[1]))
            case "C": for i in stride(from: 0, to: n.count - 5, by: 6) { p.addCurve(to: CGPoint(x: n[i + 4], y: n[i + 5]), control1: CGPoint(x: n[i], y: n[i + 1]), control2: CGPoint(x: n[i + 2], y: n[i + 3])) }
            default: break
            }
            n = []
        }
        for c in d {
            if "MLCZ".contains(c) { close(); draw(); op = c; if c == "Z" { p.closeSubpath() } }
            else if c == " " { close() } else { number.append(c) }
        }
        close(); draw()
        return p
    }

    static func color(_ a: UInt32, _ b: UInt32 = 0, _ t: Double = 0) -> Color {
        func c(_ s: UInt32) -> Double { (Double(a >> s & 255) * (1 - t) + Double(b >> s & 255) * t) / 255 }
        return Color(red: c(16), green: c(8), blue: c(0))
    }
}

/// Dibuja la cara sobre el color del perfil.
struct FaceDrawing: View {
    var face: AvatarFace
    var body: some View {
        Canvas { g, size in
            func pick(_ l: [UInt32], _ i: Int) -> UInt32 { l[min(max(0, i), l.count - 1)] }
            let skin = pick(FaceParts.skins, face.skin), tone = pick(FaceParts.tones, face.tone), iris = pick(FaceParts.eyes, face.eyes)
            let hair = min(max(0, face.hair), FaceParts.hairNames.count - 1), dark = face.skin >= 4, light = [3, 5].contains(face.tone)
            let shade = FaceParts.color(skin, 0x5A1E10, 0.22), line = dark ? FaceParts.color(skin, 0x000000, 0.62) : FaceParts.color(skin, 0x4A140C, 0.55)
            // Un poco más cerca que el dibujo original, para que se lea en chiquito
            g.scaleBy(x: size.width / 100, y: size.height / 100)
            g.translateBy(x: 50, y: 60); g.scaleBy(x: 1.12, y: 1.12); g.translateBy(x: -50, y: -60)
            // Con sombrero, el cabello no sale por arriba
            let brim: Double? = face.wear.contains("gorra") ? 39 : face.wear.contains("sombrero") ? 36 : nil
            func hairdo(_ p: Path, _ c: Color, behind: Bool) {
                g.drawLayer { l in
                    if let brim { l.clip(to: behind ? Path(roundedRect: CGRect(x: 13, y: brim - 5, width: 74, height: 80), cornerRadius: 14) : Path(CGRect(x: 0, y: brim, width: 100, height: 80))) }
                    l.fill(p, with: .color(c))
                }
            }
            hairdo(FaceParts.backs[hair], FaceParts.color(tone, 0x000000, 0.18), behind: true)
            g.fill(FaceParts.shirt, with: .color(.white)); g.fill(FaceParts.neck, with: .color(shade))
            g.fill(FaceParts.ears, with: .color(FaceParts.color(skin))); g.fill(FaceParts.head, with: .color(FaceParts.color(skin)))
            func dot(_ x: Double, _ y: Double, _ rx: Double, _ ry: Double, _ c: Color) { g.fill(Path(ellipseIn: CGRect(x: x - rx, y: y - ry, width: rx * 2, height: ry * 2)), with: .color(c)) }
            for x in [41.5, 58.5] {
                dot(x, 48.5, 4.3, 3.7, .white); dot(x, 48.7, 3.1, 3.1, FaceParts.color(iris)); dot(x, 48.7, 1.55, 1.55, FaceParts.color(0x120C0C)); dot(x + 1.1, 47.5, 0.85, 0.85, .white)
            }
            func stroke(_ p: Path, _ c: Color, _ w: Double) { g.stroke(p, with: .color(c), style: StrokeStyle(lineWidth: w, lineCap: .round)) }
            stroke(FaceParts.brows, light ? FaceParts.color(tone, 0x3A2410, 0.35) : FaceParts.color(tone, 0x000000, 0.25), 1.9)
            stroke(FaceParts.nose, dark ? FaceParts.color(skin, 0x000000, 0.35) : shade, 1.6)
            switch face.mouth {
            case 0: stroke(FaceParts.neutral, line, 1.9)
            case 1: stroke(FaceParts.smile, line, 2)
            default: g.fill(FaceParts.mouth, with: .color(FaceParts.color(0x6B1E22))); g.fill(FaceParts.teeth, with: .color(.white))
            }
            hairdo(FaceParts.fronts[hair], FaceParts.color(tone), behind: false)
            for id in ["aretes", "lentes", "sol", "sombrero", "gorra"] where face.wear.contains(id) { if let w = FaceParts.wear.first(where: { $0.id == id }) { paint(w.layers, in: &g) } }
        }
    }
}

private func paint(_ layers: [FaceParts.Layer], in g: inout GraphicsContext) {
    for l in layers { if l.line > 0 { g.stroke(l.path, with: .color(l.color), style: StrokeStyle(lineWidth: l.line, lineCap: .round)) } else { g.fill(l.path, with: .color(l.color)) } }
}

/// El dibujo de un cuarto: un sillón para la sala, una cama para la recámara...
struct RoomDrawing: View {
    var room: String
    var body: some View {
        Canvas { g, size in
            g.scaleBy(x: size.width / 100, y: size.height / 100)
            paint(FaceParts.rooms.first { $0.id == room }?.layers ?? [], in: &g)
        }
    }
}

/// Lo que va dentro del círculo del perfil.
struct ProfileDrawing: View {
    var face: AvatarFace
    var body: some View { if let r = face.room { RoomDrawing(room: r) } else { FaceDrawing(face: face) } }
}

/// Para perfiles que son de un lugar y no de una persona.
struct RoomPicker: View {
    @Binding var face: AvatarFace
    var tint: Color
    var picked: (String) -> Void
    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 84), spacing: 10)], spacing: 16) {
            ForEach(FaceParts.rooms) { r in
                let on = face.room == r.id
                Button { face.room = r.id; picked(r.name) } label: {
                    VStack(spacing: 6) {
                        RoomDrawing(room: r.id).background(tint.gradient).clipShape(.circle).frame(width: 74, height: 74).padding(3).overlay { Circle().stroke(.white, lineWidth: on ? 3 : 0) }
                        Text(r.name).font(.system(size: 12, weight: .medium)).foregroundStyle(on ? .white : Color.suave).lineLimit(1)
                    }
                    .frame(maxWidth: .infinity).contentShape(.rect)
                }
                .buttonStyle(.plain).accessibilityLabel(r.name).accessibilityAddTraits(on ? .isSelected : []).accessibilityIdentifier("cuarto-\(r.id)")
            }
        }
    }
}

/// Las opciones para armar la cara.
struct FaceEditor: View {
    @Binding var face: AvatarFace
    var tint: Color

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            row("Tono de piel") { ForEach(FaceParts.skins.indices, id: \.self) { i in swatch(FaceParts.skins[i], face.skin == i, "Piel \(i + 1)") { face.skin = i } } }
            row("Peinado de hombre") { ForEach(0..<FaceParts.men, id: \.self) { i in option(face.hair == i, FaceParts.hairNames[i]) { $0.hair = i } } }
            row("Peinado de mujer") { ForEach(FaceParts.men..<FaceParts.hairNames.count, id: \.self) { i in option(face.hair == i, FaceParts.hairNames[i]) { $0.hair = i } } }
            row("Color de cabello") { ForEach(FaceParts.tones.indices, id: \.self) { i in swatch(FaceParts.tones[i], face.tone == i, FaceParts.toneNames[i]) { face.tone = i } } }
            row("Color de ojos") { ForEach(FaceParts.eyes.indices, id: \.self) { i in swatch(FaceParts.eyes[i], face.eyes == i, FaceParts.eyeNames[i]) { face.eyes = i } } }
            row("Expresión") { ForEach(FaceParts.mouths.indices, id: \.self) { i in option(face.mouth == i, FaceParts.mouths[i]) { $0.mouth = i } } }
            row("Accesorios (puedes ponerte varios)") {
                ForEach(FaceParts.wear) { w in
                    option(face.wear.contains(w.id), w.name) { f in
                        if f.wear.contains(w.id) { f.wear.removeAll { $0 == w.id } } else { f.wear.removeAll { $0 == FaceParts.rivals[w.id] }; f.wear.append(w.id) }
                    }
                }
            }
        }
    }

    private func row(_ name: String, @ViewBuilder _ items: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(name).font(.system(size: 14, weight: .semibold)).foregroundStyle(Color.suave)
            ScrollView(.horizontal) { HStack(alignment: .top, spacing: 10) { items() }.padding(4) }.scrollIndicators(.never).arrows()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func swatch(_ c: UInt32, _ on: Bool, _ name: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) { Circle().fill(FaceParts.color(c)).frame(width: 38, height: 38).overlay { Circle().stroke(.white.opacity(0.25), lineWidth: 1) }.padding(4).overlay { Circle().stroke(.white, lineWidth: on ? 3 : 0) } }
            .buttonStyle(.plain).accessibilityLabel(name).accessibilityAddTraits(on ? .isSelected : [])
    }

    private func option(_ on: Bool, _ name: String, _ change: @escaping (inout AvatarFace) -> Void) -> some View {
        var f = face; if !on { change(&f) }
        return Button { change(&face) } label: {
            VStack(spacing: 5) {
                FaceDrawing(face: f).background(tint.gradient).clipShape(.circle).frame(width: 64, height: 64).padding(3).overlay { Circle().stroke(.white, lineWidth: on ? 3 : 0) }
                Text(name).font(.system(size: 11, weight: .medium)).foregroundStyle(on ? .white : Color.suave).lineLimit(1).minimumScaleFactor(0.8)
            }
            .frame(width: 76).contentShape(.rect)
        }
        .buttonStyle(.plain).accessibilityLabel(name).accessibilityAddTraits(on ? .isSelected : [])
    }
}
