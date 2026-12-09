import XCTest

@testable import Flow

// Docs links in a message become cards: which addresses name a Docs file on this server, and the small preview the
// server sends for one.
final class DocsReferencesTests: XCTestCase {
    private let origin = URL(string: "https://app.freeflow.im")!

    func testFindsDocsLinksOnThisServer() {
        let body = "Plan: https://app.freeflow.im/docs/doc/abc123, deck https://app.freeflow.im/docs/d/d1 and https://app.freeflow.im/docs/f/img9."
        let links = DocsLink.links(in: body, origin: origin)
        XCTAssertEqual(links.map(\.id), ["abc123", "d1", "img9"])
        XCTAssertEqual(links.map(\.kind), ["sheet", "sheet", "file"])
        XCTAssertEqual(links.map(\.fileKind), ["doc", "deck", "file"])
        XCTAssertEqual(links[0].url, "https://app.freeflow.im/docs/doc/abc123")
        XCTAssertEqual(links[0].ref(in: "org1"), "org1/docs/sheet/abc123")
    }

    func testLeavesOtherLinksAlone() {
        let body = "https://elsewhere.com/docs/doc/x https://app.freeflow.im/docs/ https://app.freeflow.im/chat/dev"
        XCTAssertTrue(DocsLink.links(in: body, origin: origin).isEmpty)
    }

    func testOldWorkspacePathAndOneCardPerFile() {
        let body = "https://app.freeflow.im/workspace/s/s1 https://app.freeflow.im/docs/s/s1"
        XCTAssertEqual(DocsLink.links(in: body, origin: origin).map(\.id), ["s1"])
    }

    func testAtMostThreeCards() {
        let body = (1...5).map { "https://app.freeflow.im/docs/doc/d\($0)" }.joined(separator: " ")
        XCTAssertEqual(DocsLink.links(in: body, origin: origin).count, 3)
    }

    func testDecodesCardPreviews() throws {
        let decode = { (json: String) in try JSONDecoder().decode(CardPreviewResponse.self, from: Data(json.utf8)).card }
        XCTAssertEqual(try decode(#"{"card":{"kind":"text","text":"Hello"}}"#), .text("Hello"))
        XCTAssertEqual(try decode(#"{"card":{"kind":"grid","rows":[["a","1"]]}}"#), .grid([["a", "1"]]))
        XCTAssertEqual(
            try decode(##"{"card":{"kind":"slide","bg":"#111","color":"#fff","title":"T","lines":["x"]}}"##),
            .slide(bg: "#111", color: "#fff", title: "T", lines: ["x"]))
        XCTAssertEqual(try decode(#"{"card":{"kind":"image"}}"#), .image)
        XCTAssertEqual(try decode(#"{"card":{"kind":"something new"}}"#), CardPreview.none)
    }

    func testSlideColors() {
        XCTAssertNotNil(DocsCardView.color(css: "#1f2a3b"))
        XCTAssertNotNil(DocsCardView.color(css: "#fff"))
        XCTAssertNil(DocsCardView.color(css: "linear-gradient(red, blue)"))
    }
}
