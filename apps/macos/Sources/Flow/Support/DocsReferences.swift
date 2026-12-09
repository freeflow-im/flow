import Foundation

/// A link to a Docs file in a message (docs/specs/platform.md §5.3): the native clients' share of the web's
/// `referencesIn` (packages/web/src/lib/references.ts) for Docs alone. A link on this connection's server to
/// `/docs/<s|d|doc|md|f>/<id>` names a file, which the message list draws as a card (`DocsCardView`) — the same card the
/// web draws (ReferenceChip, DocCardPreview). Shared by the macOS and iOS message lists.
struct DocsLink: Hashable, Sendable {
    /// The address as written.
    let url: String
    /// `sheet` (a document, presentation, spreadsheet or Markdown) or `file` (a stored file), as references name them.
    let kind: String
    let id: String
    /// The kind of file the address says (`doc`, `deck`, `sheet`, `markdown`, `file`), for the icon before it resolves.
    let fileKind: String

    /// The formatted reference in an organization: `<org>/docs/<kind>/<id>`.
    func ref(in organizationId: String) -> String { "\(organizationId)/docs/\(kind)/\(id)" }

    /// At most this many cards under one message, as on the web.
    static let maxPerMessage = 3

    private static let pathKinds: [String: String] = ["s": "sheet", "d": "deck", "doc": "doc", "md": "markdown", "f": "file"]
    private static let urlPattern = try! NSRegularExpression(pattern: #"https?://[^\s<>()\[\]"'`]+"#)

    /// The Docs files a message's text links to on `origin`, each once, in order.
    static func links(in body: String, origin: URL) -> [DocsLink] {
        guard body.contains("/docs/") || body.contains("/workspace/") else { return [] }
        let ns = body as NSString
        var out: [DocsLink] = []
        var seen = Set<String>()
        for m in urlPattern.matches(in: body, range: NSRange(location: 0, length: ns.length)) {
            var raw = ns.substring(with: m.range)
            while let last = raw.last, ".,;:!?)".contains(last) { raw.removeLast() }
            guard let link = parse(raw, origin: origin), seen.insert(link.kind + "/" + link.id).inserted else { continue }
            out.append(link)
            if out.count >= maxPerMessage { break }
        }
        return out
    }

    /// One address, when it names a Docs file on `origin` (the same scheme, host and port).
    static func parse(_ raw: String, origin: URL) -> DocsLink? {
        guard let u = URLComponents(string: raw), u.scheme?.lowercased() == origin.scheme?.lowercased(),
              u.host?.lowercased() == origin.host?.lowercased(), (u.port ?? defaultPort(u.scheme)) == (origin.port ?? defaultPort(origin.scheme))
        else { return nil }
        let parts = u.path.split(separator: "/", omittingEmptySubsequences: true).map(String.init)
        guard parts.count == 3, parts[0] == "docs" || parts[0] == "workspace", let fileKind = pathKinds[parts[1]], !parts[2].isEmpty
        else { return nil }
        let id = parts[2].removingPercentEncoding ?? parts[2]
        return DocsLink(url: raw, kind: fileKind == "file" ? "file" : "sheet", id: id, fileKind: fileKind)
    }

    private static func defaultPort(_ scheme: String?) -> Int? {
        switch scheme?.lowercased() {
        case "https": return 443
        case "http": return 80
        default: return nil
        }
    }

    /// The file's icon, as the suite's chips show it (@flow/shared/addresses' iconOf).
    static func icon(fileKind: String?, type: String? = nil) -> String {
        switch fileKind {
        case "deck": return "📽️"
        case "sheet": return "📊"
        case "markdown": return "📝"
        case "doc": return "📄"
        default: return "📎"
        }
    }

    /// "Document", "Presentation" …: what the card says it is.
    static func label(fileKind: String?) -> String {
        switch fileKind {
        case "deck": return "Presentation"
        case "sheet": return "Spreadsheet"
        case "markdown": return "Markdown"
        case "doc": return "Document"
        case "whiteboard": return "Whiteboard"
        default: return "File"
        }
    }
}

/// A reference as GET /v1/references resolves it for the reader (@flow/shared/addresses' ResolvedReference).
struct ResolvedReference: Decodable, Sendable, Equatable {
    let ref: String
    var title: String?
    var icon: String?
    var url: String?
    var fileKind: String?
    var role: String?
    var denied: Bool?
}

struct ResolvedReferences: Decodable, Sendable {
    let references: [ResolvedReference]
}

/// The small picture on a Docs file's card (@flow/shared/addresses' CardPreview; GET /v1/references/preview).
enum CardPreview: Decodable, Sendable, Equatable {
    case text(String)
    case grid([[String]])
    case slide(bg: String, color: String, title: String, lines: [String])
    case image
    case none

    private enum Keys: String, CodingKey { case kind, text, rows, bg, color, title, lines }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        switch try c.decode(String.self, forKey: .kind) {
        case "text": self = .text(try c.decode(String.self, forKey: .text))
        case "grid": self = .grid(try c.decode([[String]].self, forKey: .rows))
        case "slide":
            self = .slide(
                bg: (try? c.decode(String.self, forKey: .bg)) ?? "#ffffff",
                color: (try? c.decode(String.self, forKey: .color)) ?? "#1f1f1f",
                title: (try? c.decode(String.self, forKey: .title)) ?? "",
                lines: (try? c.decode([String].self, forKey: .lines)) ?? []
            )
        case "image": self = .image
        default: self = .none
        }
    }
}

struct CardPreviewResponse: Decodable, Sendable {
    let card: CardPreview
}

/// One Docs link's card, as `SyncEngine.docsCard` makes it.
struct DocsCard: Sendable, Equatable {
    let link: DocsLink
    let ref: String
    let title: String
    let fileKind: String
    let preview: CardPreview
    /// The picture, for a stored image file.
    let image: Data?
}
