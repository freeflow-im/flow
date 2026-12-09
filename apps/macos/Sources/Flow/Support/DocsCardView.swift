import SwiftUI
#if os(macOS)
import AppKit
#else
import UIKit
#endif

/// A Docs file linked in a message, drawn as a card: a small picture of the file (the start of a document, a
/// spreadsheet's first cells, a presentation's first slide, or a picture), its title and what it is. The same card the
/// web draws (ReferenceChip, DocCardPreview). Shared by the macOS and iOS message lists. Shows nothing until the
/// server has answered, and nothing at all when the reader cannot open the file.
struct DocsCardView: View {
    let link: DocsLink
    let channelId: String
    let engine: SyncEngine
    @State private var card: DocsCard?
    @Environment(\.openURL) private var openURL

    static let previewSize = CGSize(width: 144, height: 90)

    var body: some View {
        Group {
            if let card {
                Button { open() } label: { content(card) }
                    .buttonStyle(.plain)
                    .help("Open \(card.title) in Docs")
                    .accessibilityIdentifier("docs.card.\(link.id)")
            }
        }
        .task(id: link) {
            card = await engine.docsCard(for: link, channelId: channelId)
        }
    }

    private func open() {
        if let url = URL(string: link.url) { openURL(url) }
    }

    private func content(_ card: DocsCard) -> some View {
        HStack(alignment: .top, spacing: 10) {
            preview(card)
                .frame(width: Self.previewSize.width, height: Self.previewSize.height)
                .clipShape(RoundedRectangle(cornerRadius: 6))
                .overlay(RoundedRectangle(cornerRadius: 6).stroke(MC.hairline, lineWidth: 1))
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 5) {
                    Text(DocsLink.icon(fileKind: card.fileKind)).flowFont(size: 13)
                    Text(card.title.isEmpty ? "Untitled" : card.title)
                        .flowFont(size: 13.5, weight: .semibold)
                        .foregroundStyle(MC.ink)
                        .lineLimit(2)
                }
                Text(DocsLink.label(fileKind: card.fileKind))
                    .flowFont(size: 12)
                    .foregroundStyle(MC.muted)
                Text("Open")
                    .flowFont(size: 12, weight: .semibold)
                    .foregroundStyle(MC.accent)
                    .padding(.top, 4)
            }
            Spacer(minLength: 0)
        }
        .padding(8)
        .frame(maxWidth: 380, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 10).fill(Color.white))
        .overlay(RoundedRectangle(cornerRadius: 10).stroke(MC.hairline, lineWidth: 1))
        .contentShape(Rectangle())
    }

    @ViewBuilder
    private func preview(_ card: DocsCard) -> some View {
        switch card.preview {
        case .text(let text):
            Text(text)
                .flowFont(size: 7.5)
                .foregroundStyle(MC.inkSoft)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .padding(6)
                .background(Color.white)
        case .grid(let rows):
            VStack(spacing: 0) {
                ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                    HStack(spacing: 0) {
                        ForEach(Array(row.enumerated()), id: \.offset) { _, cell in
                            Text(cell)
                                .flowFont(size: 7.5)
                                .foregroundStyle(MC.ink)
                                .lineLimit(1)
                                .padding(.horizontal, 3)
                                .frame(maxWidth: .infinity, minHeight: 15, alignment: .leading)
                                .overlay(Rectangle().stroke(MC.hairline, lineWidth: 0.5))
                        }
                    }
                }
                Spacer(minLength: 0)
            }
            .background(Color.white)
        case .slide(let bg, let color, let title, let lines):
            VStack(alignment: .leading, spacing: 3) {
                Text(title).flowFont(size: 9, weight: .bold).lineLimit(2)
                ForEach(Array(lines.prefix(3).enumerated()), id: \.offset) { _, line in
                    Text(line).flowFont(size: 6.5).lineLimit(1)
                }
                Spacer(minLength: 0)
            }
            .foregroundStyle(Self.color(css: color) ?? MC.ink)
            .padding(8)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .background(Self.color(css: bg) ?? Color.white)
        case .image:
            if let data = card.image, let image = Self.image(data) {
                image.resizable().aspectRatio(contentMode: .fill)
            } else {
                iconBox(card)
            }
        case .none:
            iconBox(card)
        }
    }

    private func iconBox(_ card: DocsCard) -> some View {
        Text(DocsLink.icon(fileKind: card.fileKind))
            .flowFont(size: 28)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(MC.daypill)
    }

    private static func image(_ data: Data) -> Image? {
        #if os(macOS)
        return NSImage(data: data).map { Image(nsImage: $0) }
        #else
        return UIImage(data: data).map { Image(uiImage: $0) }
        #endif
    }

    /// A CSS color the server sends for a slide: `#rgb` or `#rrggbb`; nil for anything else.
    static func color(css: String) -> Color? {
        var hex = css.trimmingCharacters(in: .whitespaces)
        guard hex.hasPrefix("#") else { return nil }
        hex.removeFirst()
        if hex.count == 3 { hex = hex.map { "\($0)\($0)" }.joined() }
        guard hex.count == 6, let value = UInt32(hex, radix: 16) else { return nil }
        return Color(hex: value)
    }
}
