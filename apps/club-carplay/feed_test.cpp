#include "control_socket.h"
#include "feed.h"
#include "idr_gate.h"

#include <algorithm>
#include <array>
#include <cassert>
#include <cstdio>
#include <cerrno>
#include <csignal>
#include <cstdlib>
#include <sys/socket.h>
#include <sys/stat.h>
#include <unistd.h>

using namespace carplay;

static void recovery_test()
{
    IdrGate gate;
    woc::NalReader reader;
    unsigned frames = 0;
    bool clean = false;
    const auto push = [&](unsigned type, unsigned payload = 0x80) {
        const uint8_t nal[] = {0, 0, 0, 1, uint8_t(type), uint8_t(payload)};
        gate.push(reader, nal, sizeof nal, false, [&](const woc::AccessUnit &) { assert(false); });
        gate.push(reader, nullptr, 0, true, [&](const woc::AccessUnit &au) {
            assert(gate.accepts(au));
            if (gate.need_idr)
                assert(au.idr && au.sps && au.size == 18 && au.data[10] == 8);
            ++frames;
            gate.decoded(clean);
        });
    };
    push(1);
    push(5);
    push(7);
    push(8);
    push(1);
    push(5, 0x40);
    assert(!frames);
    push(5);
    assert(gate.need_idr && frames == 1);
    push(1);
    clean = true;
    push(5);
    push(1);
    assert(!gate.need_idr && frames == 3);
    reader.reset();
    gate.lost();
    push(1);
    push(5, 0x40);
    push(5);
    assert(!gate.need_idr && frames == 4);
    assert(!restart_due(100, 1300, 1300, -5000));
    assert(restart_due(100, 1301, 1301, -5000));
    assert(!restart_due(100, 1301, 2000, -5000));
    assert(!restart_due(100, 6300, 6300, 1301));
    assert(restart_due(100, 6301, 6301, 1301));
    std::puts("PASS IDR recovery, cached parameters, partial slices and restart cooldown");
}

void scale_test()
{
    Layout layout;
    assert(parse_layout(R"({"mode":"road","rect":{"h":421,"w":501,"x":620,"y":325},"introActive":false,"target":"arcade87","type":"layout","revision":12,"visible":true})", layout));
    assert(layout.target == "arcade87");
    assert(layout.active() && !layout.intro && layout.revision == 12 && layout.rect.x == 620);
    assert(layout.rect.vw() == 500 && layout.rect.vh() == 420);
    assert(!parse_layout(R"({"type":"layout","revision":13,"target":"widget","visible":true,"introActive":false,"rect":{"x":2200,"y":0,"w":64,"h":32}})", layout));
    assert(parse_layout(R"({"type":"layout","revision":13,"target":"widget","visible":true,"introActive":false,"rect":null})", layout));
    assert(!layout.active());
    assert(!parse_layout(R"({"type":"layout","revision":13,"target":"widget","visible":"true","introActive":false,"rect":null})", layout));
    assert(!parse_layout(R"({"type":"layout","revision":13,"target":"widget","visible":1,"introActive":false,"rect":null})", layout));
    for (const char *target : {"\"\"", "\"Arcade87\"", "\"arcade-87\"", "87"}) {
        assert(!parse_layout(std::string(R"({"type":"layout","revision":13,"target":)") + target +
                             R"(,"visible":true,"introActive":false,"rect":null})", layout));
    }

    std::vector<uint8_t> y(16 * 8, 64), uv(16 * 4);
    for (unsigned i = 0; i < uv.size(); i += 2) {
        uv[i] = 77;
        uv[i + 1] = 158;
    }
    const Nv12 wide{y.data(), uv.data(), 16, 8, 16};
    assert(is_uniform(wide));
    y.at(4) = 100;
    assert(!is_uniform(wide));
    y.at(4) = 64;
    uv.at(4) = 100;
    assert(!is_uniform(wide));
    uv.at(4) = 77;
    std::vector<uint8_t> atlas;
    const unsigned pitch = 224;
    y.assign(pitch * 96, 150);
    uv.assign(pitch * 48, 128);
    y[2 * pitch + 2] = 158;
    for (unsigned row = 8; row < 88; ++row)
        for (unsigned x = 12; x < 204; ++x)
            y[row * pitch + x] = uint8_t(x - 8);
    for (unsigned row = 4; row < 44; ++row)
        for (unsigned x = 12; x < 204; x += 2) {
            uv[row * pitch + x] = 88;
            uv[row * pitch + x + 1] = 172;
        }
    const Nv12 bordered{y.data(), uv.data(), 216, 96, pitch};

    auto video = cover(bordered, {0, 0, 80, 80}, atlas);
    assert(video.active.x == 12 && video.active.y == 8 && video.active.w == 192 && video.active.h == 80);
    assert(video.crop.x == 68 && video.crop.y == 8 && video.crop.w == 80 && video.crop.h == 80);
    assert(atlas.size() == 80 * 80 * 3 / 2);
    for (unsigned row = 0; row < 80; ++row) {
        assert(atlas.at(row * 80) == 60 && atlas.at(row * 80 + 79) == 139);
    }

    video = cover(bordered, {0, 0, 192, 64}, atlas);
    assert(video.crop.x == 12 && video.crop.y == 16 && video.crop.w == 192 && video.crop.h == 64);
    assert(atlas.size() == 192 * 64 * 3 / 2);
    for (unsigned row = 0; row < 64; ++row) {
        assert(atlas.at(row * 192) == 4 && atlas.at(row * 192 + 191) == 195);
    }

    video = cover(bordered, {0, 0, 2240, 896}, atlas);
    assert(video.crop.w == 192 && video.crop.h == 76);
    assert(atlas.size() == 1920 * 720 * 3 / 2);
    assert(atlas.front() == 4 && atlas.at(1920 * 720 - 1) == 195);

    video = cover(bordered, {0, 0, 64, 80}, atlas);
    assert(video.crop.x == 76 && video.crop.y == 8 && video.crop.w == 64 && video.crop.h == 80);
    assert(atlas.at(0) == 68 && atlas.at(64 * 80 - 1) == 131);
    assert(atlas.at(64 * 80) == 88 && atlas.back() == 172);

    std::fill(y.begin(), y.end(), 150);
    assert(detect_active_bounds(bordered).x == 12); // Chroma alone marks the active area.
    std::fill(uv.begin(), uv.end(), 128);
    auto bounds = detect_active_bounds(bordered);
    assert(bounds.x == 0 && bounds.y == 0 && bounds.w == 216 && bounds.h == 96);
    y[40 * pitch + 60] = 32;
    bounds = detect_active_bounds(bordered);
    assert(bounds.x == 0 && bounds.y == 0 && bounds.w == 216 && bounds.h == 96);

    y.resize(96 * 48);
    uv.resize(96 * 24);
    for (unsigned row = 0; row < 48; ++row)
        for (unsigned x = 0; x < 96; ++x)
            y[row * 96 + x] = (x + row) % 2 ? 200 : 20;
    for (unsigned row = 0; row < 24; ++row)
        for (unsigned x = 0; x < 48; ++x) {
            uv[row * 96 + 2 * x] = (x + row) % 2 ? 180 : 90;
            uv[row * 96 + 2 * x + 1] = (x + row) % 2 ? 42 : 222;
        }
    cover({y.data(), uv.data(), 96, 48, 96}, {0, 0, 64, 32}, atlas);
    assert(atlas.at(0) == 100 && atlas.at(2) == 120);
    assert(atlas.at(64 * 32) == 130 && atlas.at(64 * 32 + 2) == 140);
    assert(atlas.at(64 * 32 + 32) == 142 && atlas.at(64 * 32 + 34) == 122);

    const uint8_t small_y[] = {20, 84, 148, 212}, small_uv[] = {90, 222};
    cover({small_y, small_uv, 2, 2, 2}, {0, 0, 64, 64}, atlas);
    assert(atlas.at(0) == 20 && atlas.at(64 * 64 - 1) == 212);
    assert(atlas.at(64 * 31 + 31) == 113 && atlas.at(64 * 32 + 32) == 119);
    std::puts("PASS active bounds, centered cover, full-height narrow crop and filtered YUV");
}

// Independent area average. Measure each source cell's overlap in integer
// destination units, then round once for the whole output pixel.
static unsigned reference_pixel(unsigned plane, unsigned x, unsigned y)
{
    return 20 + (x * 31 + y * 57 + x * y + plane * 71) % 213;
}

static void check_plane(const std::vector<uint8_t> &atlas, unsigned offset, unsigned plane,
                        Rect crop, unsigned w, unsigned h)
{
    for (unsigned y = 0; y < h; ++y) {
        for (unsigned x = 0; x < w; ++x) {
            unsigned left = x * crop.w, right = left + crop.w;
            unsigned top = y * crop.h, bottom = top + crop.h;
            uint64_t sum = 0;
            for (unsigned j = top / h; j * h < bottom; ++j)
                for (unsigned i = left / w; i * w < right; ++i) {
                    unsigned dx = std::min(right, (i + 1) * w) - std::max(left, i * w);
                    unsigned dy = std::min(bottom, (j + 1) * h) - std::max(top, j * h);
                    sum += uint64_t(dx) * dy * reference_pixel(plane, crop.x + i, crop.y + j);
                }
            unsigned area = crop.w * crop.h;
            assert(atlas.at(offset + y * 320 + x) == (sum + area / 2) / area);
        }
    }
}

static void road_test()
{
    for (unsigned pitch : {1920u, 2048u}) {
        // VPP aligns a 900-line NV12 surface to 912 rows before UV.
        std::vector<uint8_t> surface(pitch * 912 * 3 / 2, 255);
        auto *uv = surface.data() + pitch * 912;
        for (unsigned y = 0; y < 900; ++y)
            for (unsigned x = 0; x < 1920; ++x) {
                bool active = x >= 328 && x < 1872 && y >= 148 && y < 792;
                surface[y * pitch + x] = active ? reference_pixel(0, x, y) : 0;
                if (!(y % 2))
                    uv[y / 2 * pitch + x] = active ? reference_pixel(1 + x % 2, x / 2, y / 2) : 128;
            }
        Nv12 decoded{surface.data(), uv, 1920, 900, pitch};
        Picture picture;
        picture.copy(decoded, 1);
        for (auto src : {decoded, picture.view()}) {
            std::vector<uint8_t> atlas;
            auto crop = cover(src, {0, 0, 320, 476}, atlas).crop;
            assert(atlas.size() == 320 * 476 * 3 / 2);
            assert(crop.x == 884 && crop.y == 148 && crop.w == 432 && crop.h == 644);
            check_plane(atlas, 0, 0, crop, 320, 476);
            Rect chroma{crop.x / 2, crop.y / 2, crop.w / 2, crop.h / 2};
            check_plane(atlas, 476 * 320, 1, chroma, 160, 238);
            check_plane(atlas, 476 * 320 + 160, 2, chroma, 160, 238);
        }
        ActiveBounds previous;
        std::vector<uint8_t> atlas;
        auto initial = cover(decoded, {0, 0, 320, 476}, atlas, &previous);
        for (unsigned top : {144u, 148u, 136u}) {
            for (unsigned row = 136; row < 148; ++row)
                std::fill_n(surface.data() + row * pitch + 328, 1544, row >= top ? 80 : 0);
            auto moved = cover(decoded, {0, 0, 320, 476}, atlas, &previous);
            assert(moved.active.y == (top == 136 ? 136 : 148));
            assert(moved.crop.y == moved.active.y);
            if (top != 136)
                assert(moved.crop.x == initial.crop.x && moved.crop.w == initial.crop.w &&
                       moved.crop.h == initial.crop.h);
        }
        const auto sample = [&](bool expanded) {
            surface[1] = surface[899 * pitch + 1919] = expanded ? 90 : 0;
            return cover(decoded, {0, 0, 320, 476}, atlas, &previous).active;
        };
        assert(sample(true).y == 136);
        assert(sample(false).y == 136);
        assert(sample(true).y == 136);
        assert(sample(true).y == 136);
        assert(sample(true).w == 1920 && previous.rect.h == 900);
        assert(sample(false).y == 136);
        previous = {};
        assert(sample(true).w == 1920);

    }
    std::puts("PASS 1920x900 NV12 through padded decoder copy and filtered ROAD atlas");
}

namespace {

void send_all(int fd, const std::string &bytes)
{
    size_t sent = 0;
    while (sent < bytes.size()) {
        const auto n = write(fd, bytes.data() + sent, bytes.size() - sent);
        assert(n > 0);
        sent += n;
    }
}

std::string read_available(int fd, bool *closed = nullptr)
{
    std::string bytes;
    char buf[8192];
    for (;;) {
        const auto n = read(fd, buf, sizeof buf);
        if (n <= 0) {
            assert(n == 0 || errno == EAGAIN || errno == EWOULDBLOCK);
            if (closed)
                *closed = n == 0;
            return bytes;
        }
        bytes.append(buf, n);
    }
}

std::array<int, 2> pair()
{
    std::array<int, 2> fds;
    assert(socketpair(AF_UNIX, SOCK_STREAM, 0, fds.data()) == 0);
    prepare_fd(fds[0]);
    prepare_fd(fds[1]);
    return fds;
}

std::string layout(unsigned revision, bool visible, bool intro, const char *rect, const char *target = "widget")
{
    return std::string("{\"type\":\"layout\",\"target\":\"") + target + "\",\"mode\":\"road\",\"revision\":" +
        std::to_string(revision) + ",\"visible\":" + (visible ? "true" : "false") +
        ",\"introActive\":" + (intro ? "true" : "false") + ",\"rect\":" + rect + "}\n";
}

void expect(int peer, unsigned revision, const char *state, unsigned w = 0, unsigned h = 0, unsigned fps = 0)
{
    auto bytes = read_available(peer);
    assert(!bytes.empty() && bytes.back() == '\n');
    assert(bytes.find('\n') == bytes.size() - 1);
    cr::Json json;
    assert(cr::parse_json(bytes, &json));
    assert(json.size() == 6 && json["type"] == "state" && json["revision"] == std::to_string(revision) &&
           json["state"] == state && json["width"] == std::to_string(w) &&
           json["height"] == std::to_string(h) && json["fps"] == std::to_string(fps));
}

void renderer_event(int fd, const char *json) { send_all(fd, cr::encode(cr::kJson, json)); }

struct RendererWire {
    cr::Json hello, layer;
    cr::FrameHeader frame;
    unsigned frames = 0, repeats = 0;
    std::string batch;

    void read_batch(int peer)
    {
        batch = read_available(peer);
        size_t offset = 0;
        while (offset < batch.size()) {
            size_t used, n;
            uint8_t type;
            const char *body;
            bool bad;
            assert(cr::next_message(batch.data() + offset, batch.size() - offset, &used, &type, &body, &n, &bad));
            offset += used;
            if (type == cr::kFrame) {
                assert(cr::parse_frame(body, n, &frame));
                assert(frame.ref == 1 && frame.rects.empty());
                ++frames;
                continue;
            }
            cr::Json json;
            assert(type == cr::kJson && cr::parse_json(std::string(body, n), &json));
            if (json["op"] == "hello")
                hello = json;
            else if (json["op"] == "layer")
                layer = json;
            else {
                assert(json["op"] == "repeat");
                ++repeats;
            }
        }
    }
};

void socket_test()
{
    int renderer = -1;
    unsigned connections = 0;
    ControlSocket control("");
    Feed feed("test-renderer", 8, [&](const std::string &path) {
        assert(path == "test-renderer");
        assert(renderer == -1);
        auto fds = pair();
        renderer = fds[0];
        ++connections;
        return fds[1];
    });
    auto dashboard = pair();
    control.attach(feed, dashboard[0]);
    const char *rect = R"({"x":620,"y":325,"w":69,"h":65})";
    const char *moved = R"({"x":1120,"y":280,"w":69,"h":65})";
    uint8_t y[64 * 32]{}, uv[64 * 16]{};
    y[0] = 80;
    Picture picture;
    const auto tick = [&](int64_t now, int64_t packet, int64_t blank = 0) {
        feed.update(now, packet, blank, picture);
        control.report(feed);
    };
    const auto frame = [&](int64_t at) { picture.copy({y, uv, 64, 32, 64}, at); };
    const auto send_layout = [&](unsigned rev, bool visible, bool intro, const char *r, int64_t at) {
        send_all(dashboard[1], layout(rev, visible, intro, r));
        control.read_layouts(feed, at);
    };
    const auto withdrawn = [&] {
        bool closed;
        read_available(renderer, &closed);
        assert(closed);
        close(renderer);
        renderer = -1;
    };
    const auto handshake = [&](int64_t at, const char *x, bool supports_repeat, unsigned revision, const char *target = "widget") {
        frame(at);
        tick(at, at);
        RendererWire wire;
        wire.read_batch(renderer);
        assert(wire.hello["proto"] == "1" && wire.hello["app"] == "arcade-carplay-feed");
        renderer_event(renderer, supports_repeat ? R"({"ev":"hello","proto":1,"repeat":1})" :
                                                    R"({"ev":"hello","proto":1})");
        tick(at + 1, at);
        tick(at + 2, at);
        wire.read_batch(renderer);
        assert(wire.layer["target"] == target && wire.layer["kind"] == "video" &&
               wire.layer["class"] == "content" && wire.layer["z"] == "-1" &&
               wire.layer["prewarm"] == "0" && wire.layer["contend"] == "0" && wire.layer["exclusive"] == "0" &&
               wire.layer["x"] == x && !wire.layer["y"].empty() && wire.layer["w"] == "69" && wire.layer["h"] == "65" &&
               wire.layer["vw"] == "68" && wire.layer["vh"] == "64" && wire.layer["fps"] == "8");
        assert(wire.frames == 1 && wire.frame.pixel_bytes == 68 * 64 * 3 / 2);
        assert(read_available(dashboard[1]).empty());
        renderer_event(renderer, R"({"ev":"layer","ref":1,"state":"shown","reason":""})");
        tick(at + 3, at);
        expect(dashboard[1], revision, "ready", 68, 64, 8);
        frame(at + 150);
        tick(at + 150, at + 150);
        tick(at + 151, at + 150);
        wire.read_batch(renderer);
        assert(wire.frames == 1 && wire.repeats == unsigned(supports_repeat));
    };

    const auto fragmented = layout(12, true, true, rect);
    send_all(dashboard[1], fragmented.substr(0, 29));
    control.read_layouts(feed, 1000);
    assert(read_available(dashboard[1]).empty());
    send_all(dashboard[1], fragmented.substr(29));
    control.read_layouts(feed, 1020);
    expect(dashboard[1], 12, "waiting");
    frame(1050);
    tick(1050, 1050);
    assert(connections == 0 && feed.wants_stream());
    send_layout(12, true, false, rect, 1100);
    expect(dashboard[1], 12, "waiting");
    tick(1100, 1100);
    assert(connections == 0);
    handshake(1150, "620", true, 12);
    std::puts("PASS fragmented NDJSON, intro gate, render layer/frame acknowledgement and supported repeat");

    send_layout(13, true, false, moved, 1350);
    expect(dashboard[1], 13, "waiting");
    withdrawn();
    send_layout(12, true, false, rect, 1360);
    assert(read_available(dashboard[1]).empty());
    handshake(1400, "1120", false, 13);
    tick(8999, 8999, 1700);
    assert(read_available(dashboard[1]).empty());
    tick(9699, 9699, 1700);
    assert(read_available(dashboard[1]).empty());
    tick(9700, 9700, 1700);
    expect(dashboard[1], 13, "waiting");
    withdrawn();
    handshake(9800, "1120", true, 13);
    std::puts("PASS revision withdrawal, ignored stale layout, skipped unsupported repeats, 8 s blank expiry and recovery");

    tick(16000, 10001);
    assert(read_available(dashboard[1]).empty());
    tick(16001, 10001);
    expect(dashboard[1], 13, "offline");
    withdrawn();
    tick(16010, 16010);
    expect(dashboard[1], 13, "waiting");
    handshake(16050, "1120", true, 13);
    send_layout(14, true, false, "null", 16250);
    expect(dashboard[1], 14, "offline");
    assert(!feed.wants_stream());
    withdrawn();
    send_layout(15, true, false, moved, 16300);
    expect(dashboard[1], 15, "waiting");
    handshake(16350, "1120", true, 15);
    send_layout(16, false, false, moved, 16550);
    expect(dashboard[1], 16, "offline");
    withdrawn();
    send_layout(17, true, false, moved, 16600);
    expect(dashboard[1], 17, "waiting");
    handshake(16650, "1120", true, 17);
    close(dashboard[1]);
    control.read_layouts(feed, 16850);
    assert(!feed.wants_stream());
    withdrawn();
    dashboard = pair();
    control.attach(feed, dashboard[0]);
    send_layout(1, true, false, rect, 16900);
    expect(dashboard[1], 1, "waiting");
    handshake(16950, "620", true, 1);
    send_all(dashboard[1], layout(1, true, false, rect, "arcade87"));
    control.read_layouts(feed, 17200);
    expect(dashboard[1], 1, "waiting");
    withdrawn();
    handshake(17250, "620", true, 1, "arcade87");
    close(dashboard[1]);
    control.read_layouts(feed, 17450);
    withdrawn();
    std::puts("PASS target-only layout change withdraws widget and sends an arcade87 video layer");
    std::puts("PASS 6 s packet timeout, null/hidden layouts, control EOF withdrawal and revision reset on reconnect");
}

void path_test()
{
    char dir[] = "build/control-test.XXXXXX";
    assert(mkdtemp(dir));
    const std::string path = std::string(dir) + "/feed.sock";
    {
        ControlSocket control(path);
        if (control.listen()) {
            struct stat info{};
            assert(lstat(path.c_str(), &info) == 0 && S_ISSOCK(info.st_mode) && (info.st_mode & 0777) == 0666);
            Feed feed("", 8);
            const int peer = connect_renderer(path);
            assert(peer >= 0);
            control.accept_peer(feed);
            assert(control.peer >= 0);
            close(peer);
            control.read_layouts(feed, 1000);
            assert(control.peer == -1);
            std::puts("PASS named Unix control socket binds with mode 0666 and accepts clients");
        } else {
            assert(errno == EPERM || errno == EACCES);
            std::puts("SKIP named Unix socket bind (host sandbox denied it); connected socketpair paths exercised");
        }
    }
    assert(unlink((path + ".lock").c_str()) == 0);
    assert(rmdir(dir) == 0);
}

} // namespace

int main()
{
    std::signal(SIGPIPE, SIG_IGN);
    recovery_test();
    road_test();
    scale_test();
    socket_test();
    path_test();
}
