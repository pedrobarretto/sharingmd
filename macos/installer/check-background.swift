import AppKit

// Check the logical size as AppKit sees it, not just the TIFF's pixel count.
let path = CommandLine.arguments[1]
let size = NSSize(width: 680, height: 396)
guard let image = NSImage(contentsOfFile: path), image.size == size,
      [1, 2].allSatisfy({ scale in
          image.representations.contains {
              $0.pixelsWide == Int(size.width) * scale && $0.pixelsHigh == Int(size.height) * scale
          }
      }) else {
    FileHandle.standardError.write(Data("Fundo inválido. Confira as versões 1x e 2x do instalador.\n".utf8))
    exit(1)
}
print("Fundo do instalador verificado em 1x e 2x.")
