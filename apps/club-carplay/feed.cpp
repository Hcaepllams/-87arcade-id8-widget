#include "feed.h"
#include "control_socket.h"

#include <algorithm>
#include <cerrno>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>

namespace carplay {
namespace {

class LayoutJson {
public:
    explicit LayoutJson(const std::string &line) : line_(line) {}

    bool parse(cr::Json &fields, cr::Json &rect)
    {
        return object(fields, &rect) && peek() == '\0' && pos_ == line_.size();
    }

private:
    char peek()
    {
        while (pos_ < line_.size() && (line_[pos_] == ' ' || line_[pos_] == '\t' || line_[pos_] == '\r'))
            ++pos_;
        return pos_ == line_.size() ? '\0' : line_[pos_];
    }

    bool take(char c)
    {
        if (peek() != c)
            return false;
        ++pos_;
        return true;
    }

    bool token(std::string &out)
    {
        const auto start = pos_;
        if (take('"')) {
            bool closed = false;
            while (pos_ < line_.size()) {
                const auto c = line_[pos_++];
                if (c == '"') {
                    closed = true;
                    break;
                }
                if (static_cast<unsigned char>(c) < 0x20)
                    return false;
                if (c == '\\' && pos_ < line_.size())
                    ++pos_;
            }
            if (!closed)
                return false;
        } else {
            while (pos_ < line_.size() && std::strchr("0123456789.eE+-truefalsn", line_[pos_]) && line_[pos_] != '\0')
                ++pos_;
        }
        out = line_.substr(start, pos_ - start);
        return !out.empty();
    }

    bool object(cr::Json &fields, cr::Json *rect)
    {
        if (!take('{'))
            return false;
        if (take('}'))
            return true;
        do {
            std::string name, value;
            if (peek() != '"' || !token(name) || !take(':'))
                return false;
            cr::Json key;
            if (!cr::parse_json("{\"key\":" + name + "}", &key))
                return false;
            name = key["key"];
            if (peek() == '{' && rect && name == "rect") {
                if (!object(*rect, nullptr))
                    return false;
                value = "{}";
            } else if (!token(value)) {
                return false;
            }
            if (!fields.emplace(name, value).second)
                return false;
        } while (take(','));
        return take('}');
    }

    const std::string &line_;
    size_t pos_ = 0;
};

bool integer(const std::string &s, uint64_t limit, uint64_t &value)
{
    if (s.empty() || s.find_first_not_of("0123456789") != std::string::npos)
        return false;
    errno = 0;
    const auto number = std::strtoull(s.c_str(), nullptr, 10);
    if (errno || number > limit)
        return false;
    value = number;
    return true;
}

unsigned effective_fps(const Rect &rect, unsigned requested)
{
    const unsigned bytes = rect.vw() * rect.vh() * 3 / 2;
    // Reserve part of the 5500 KiB/s upload budget for the UI.
    return std::min(requested, 4000 * 1024 / bytes);
}

} // namespace

bool parse_layout(const std::string &line, Layout &layout)
{
    cr::Json fields, geometry;
    Layout next;
    if (!LayoutJson(line).parse(fields, geometry) ||
        fields["type"] != "\"layout\"" ||
        !integer(fields["revision"], 9007199254740991ULL, next.revision) ||
        (fields["visible"] != "false" && fields["visible"] != "true") ||
        (fields["introActive"] != "false" && fields["introActive"] != "true"))
        return false;
    const auto &target = fields["target"];
    if (target.size() < 3 || target.front() != '"' || target.back() != '"')
        return false;
    next.target = target.substr(1, target.size() - 2);
    if (next.target.find_first_not_of("abcdefghijklmnopqrstuvwxyz0123456789") != std::string::npos)
        return false;
    next.visible = fields["visible"] == "true";
    next.intro = fields["introActive"] == "true";
    if (fields["rect"] == "{}") {
        uint64_t x, y, w, h;
        if (!integer(geometry["x"], 2240, x) || !integer(geometry["y"], 896, y) ||
            !integer(geometry["w"], 2240 - x, w) || !integer(geometry["h"], 896 - y, h))
            return false;
        next.rect = {unsigned(x), unsigned(y), unsigned(w), unsigned(h)};
    } else if (fields["rect"] != "null" || !geometry.empty()) {
        return false;
    }
    layout = next;
    return true;
}

bool is_uniform(const Nv12 &f)
{
    const std::array<uint8_t, 3> first{{f.y[0], f.uv[0], f.uv[1]}};
    for (unsigned y = 0; y < f.h; y += 4) {
        for (unsigned x = 0; x < f.w; x += 4) {
            const unsigned uv = (y / 2) * f.pitch + x;
            if (std::abs(int(f.y[y * f.pitch + x]) - first[0]) > 4 ||
                std::abs(int(f.uv[uv]) - first[1]) > 4 || std::abs(int(f.uv[uv + 1]) - first[2]) > 4)
                return false;
        }
    }
    return true;
}

void Picture::copy(const Nv12 &f, int64_t ms)
{
    w = f.w;
    h = f.h;
    pitch = (f.w + 1) & ~1u;
    at = ms;
    bytes.resize(pitch * (h + (h + 1) / 2));
    for (unsigned y = 0; y < h; ++y)
        std::memcpy(bytes.data() + y * pitch, f.y + y * f.pitch, w);
    for (unsigned y = 0; y < (h + 1) / 2; ++y)
        std::memcpy(bytes.data() + (h + y) * pitch, f.uv + y * f.pitch, pitch);
}

Rect detect_active_bounds(const Nv12 &f)
{
    const auto background = [&](unsigned x, unsigned y) {
        const auto *uv = f.uv + (y / 2) * f.pitch + (x & ~1u);
        return std::abs(int(f.y[y * f.pitch + x]) - f.y[0]) <= 8 &&
               std::abs(int(uv[0]) - f.uv[0]) <= 8 &&
               std::abs(int(uv[1]) - f.uv[1]) <= 8;
    };
    unsigned left = 0, top = 0, right = f.w, bottom = f.h;
    const auto blank_row = [&](unsigned y) {
        for (unsigned x = 0; x < f.w; ++x)
            if (!background(x, y))
                return false;
        return true;
    };
    const auto blank_column = [&](unsigned x) {
        for (unsigned y = top; y < bottom; ++y)
            if (!background(x, y))
                return false;
        return true;
    };
    while (top < bottom && blank_row(top))
        ++top;
    while (top < bottom && blank_row(bottom - 1))
        --bottom;
    while (left < right && blank_column(left))
        ++left;
    while (left < right && blank_column(right - 1))
        --right;
    if (right - left < 64 || bottom - top < 32)
        return {0, 0, f.w, f.h};

    // Keep complete chroma pairs at the detected edges.
    left &= ~1u;
    top &= ~1u;
    right = std::min((right + 1) & ~1u, f.w & ~1u);
    bottom = std::min((bottom + 1) & ~1u, f.h & ~1u);
    return {left, top, right - left, bottom - top};
}

namespace {

struct Span {
    unsigned first, last, first_weight, last_weight;
};

std::vector<Span> filter_spans(unsigned src, unsigned dst)
{
    const unsigned unit = 2 * dst;
    const unsigned width = 2 * std::max(src, dst);
    std::vector<Span> spans(dst);
    for (unsigned i = 0; i < dst; ++i) {
        // Shrink over the whole pixel footprint. For bilinear, a unit-width interval
        // starting at the clamped sample center gives the two interpolation weights.
        const unsigned start = src > dst ? 2 * i * src :
            std::min(unsigned(std::max(0, int((2 * i + 1) * src) - int(dst))), (src - 1) * unit);
        const unsigned end = start + width;
        const unsigned first = start / unit, last = (end - 1) / unit;
        spans[i] = {first, last, first == last ? width : unit - start % unit, end - last * unit};
    }
    return spans;
}

template <unsigned stride>
void scale_plane(const uint8_t *src, unsigned pitch, unsigned sw, unsigned sh,
                 uint8_t *dst, unsigned dst_pitch, unsigned dw, unsigned dh)
{
    const auto columns = filter_spans(sw, dw), rows = filter_spans(sh, dh);
    const unsigned xunit = 2 * dw, yunit = 2 * dh;
    const uint64_t weight = 4ULL * std::max(sw, dw) * std::max(sh, dh);
    for (unsigned dy = 0; dy < dh; ++dy) {
        const auto &row = rows[dy];
        unsigned x = 0;
        for (const auto &col : columns) {
            uint64_t sum = 0;
            for (unsigned sy = row.first; sy <= row.last; ++sy) {
                const auto *line = src + sy * pitch;
                unsigned value = line[col.first * stride] * col.first_weight;
                for (unsigned sx = col.first + 1; sx < col.last; ++sx)
                    value += line[sx * stride] * xunit;
                if (col.last != col.first)
                    value += line[col.last * stride] * col.last_weight;
                const unsigned yw = sy == row.first ? row.first_weight : sy == row.last ? row.last_weight : yunit;
                sum += uint64_t(value) * yw;
            }
            dst[dy * dst_pitch + x++] = (sum + weight / 2) / weight;
        }
    }
}

unsigned nearest_even(uint64_t numerator, unsigned denominator)
{
    return std::max(2u, unsigned((numerator + denominator) / (2u * denominator)) * 2);
}

} // namespace

VideoCrop cover(const Nv12 &f, const Rect &rect, std::vector<uint8_t> &atlas,
                ActiveBounds *previous)
{
    auto active = detect_active_bounds(f);
    if (previous) {
        const auto &r = previous->rect;
        const auto near = [](unsigned a, unsigned b) { return std::abs(int(a) - int(b)) <= 8; };
        const auto matches = [&](Rect a, Rect b) {
            return near(a.x, b.x) && near(a.y, b.y) &&
                   near(a.x + a.w, b.x + b.w) && near(a.y + a.h, b.y + b.h);
        };
        const bool same_size = previous->frame_w == f.w && previous->frame_h == f.h;
        if (same_size && matches(active, r)) {
            previous->matches = 0;
            active = r;
        } else if (same_size && r.usable() &&
                   uint64_t(active.w) * active.h * 4 >= uint64_t(r.w) * r.h * 5) {
            if (!previous->matches || !matches(active, previous->expansion)) {
                previous->expansion = active;
                previous->matches = 0;
            }
            if (++previous->matches < 3)
                active = r;
            else
                *previous = {f.w, f.h, active, {}, 0};
        } else {
            *previous = {f.w, f.h, active, {}, 0};
        }
    }
    const unsigned vw = rect.vw(), vh = rect.vh();
    const unsigned bw = active.w & ~1u, bh = active.h & ~1u;
    unsigned cw = bw, ch = bh;
    const auto source = uint64_t(bw) * rect.h, target = uint64_t(bh) * rect.w;
    // Use the display aspect even when the renderer caps the texture dimensions.
    if (source > target)
        cw = nearest_even(target, rect.h);
    else
        ch = nearest_even(source, rect.w);
    const unsigned cx = active.x + (((bw - cw) / 2) & ~1u);
    const unsigned cy = active.y + (((bh - ch) / 2) & ~1u);
    const size_t y_bytes = vw * vh;
    atlas.resize(y_bytes * 3 / 2);
    auto *y = atlas.data(), *uv = y + y_bytes;
    scale_plane<1>(f.y + cy * f.pitch + cx, f.pitch, cw, ch, y, vw, vw, vh);
    const auto *src_uv = f.uv + (cy / 2) * f.pitch + cx;
    scale_plane<2>(src_uv, f.pitch, cw / 2, ch / 2, uv, vw, vw / 2, vh / 2);
    scale_plane<2>(src_uv + 1, f.pitch, cw / 2, ch / 2, uv + vw / 2, vw, vw / 2, vh / 2);
    return {active, {cx, cy, cw, ch}};
}

int connect_renderer(const std::string &path)
{
    sockaddr_un address{};
    if (path.size() >= sizeof address.sun_path)
        return -1;
    address.sun_family = AF_UNIX;
    std::strcpy(address.sun_path, path.c_str());
    const int fd = socket(AF_UNIX, SOCK_STREAM, 0);
    if (fd < 0)
        return -1;
    prepare_fd(fd);
    if (connect(fd, reinterpret_cast<sockaddr *>(&address), sizeof address) == 0)
        return fd;
    close(fd);
    return -1;
}

class RenderVideo {
public:
    explicit RenderVideo(int fd) : fd_(fd)
    {
        queue({{"op", "\"hello\""}, {"app", "\"arcade-carplay-feed\""}, {"proto", "1"}});
    }

    ~RenderVideo() { close(fd_); }

    bool poll()
    {
        char bytes[4096];
        const auto n = read(fd_, bytes, sizeof bytes);
        if (n == 0 || (n < 0 && errno != EAGAIN && errno != EINTR))
            return false;
        if (n > 0)
            in_.append(bytes, n);
        size_t offset = 0;
        for (;;) {
            size_t used, count;
            uint8_t type;
            const char *body;
            bool bad;
            if (!cr::next_message(in_.data() + offset, in_.size() - offset, &used, &type, &body, &count, &bad)) {
                if (bad)
                    return false;
                break;
            }
            offset += used;
            cr::Json json;
            if (type != cr::kJson || !cr::parse_json(std::string(body, count), &json))
                continue;
            if (json["ev"] == "hello") {
                ready = json["proto"] == "1";
                repeats_ = json["repeat"] == "1";
            } else if (json["ref"] == "1") {
                if (json["ev"] == "layer")
                    shown = json["state"] == "shown";
                if (json["ev"] == "error" || json["state"] == "error") {
                    std::fprintf(stderr, "cluster-render: %s\n", json["reason"].c_str());
                    return false;
                }
            }
        }
        in_.erase(0, offset);
        if (!out_.empty()) {
            const auto written = write(fd_, out_.data() + sent_, out_.size() - sent_);
            if (written < 0 && errno != EAGAIN && errno != EINTR)
                return false;
            if (written > 0)
                sent_ += written;
            if (sent_ == out_.size()) {
                out_.clear();
                sent_ = 0;
            }
        }
        return true;
    }

    bool idle() const { return out_.empty(); }

    void frame(const Layout &layout, unsigned fps, uint64_t id, const std::vector<uint8_t> &atlas, bool duplicate)
    {
        if (!layer_) {
            const auto &r = layout.rect;
            queue({{"op", "\"layer\""}, {"ref", "1"}, {"target", cr::json_quote(layout.target)}, {"kind", "\"video\""},
                   {"class", "\"content\""}, {"z", "-1"}, {"prewarm", "0"}, {"contend", "0"}, {"exclusive", "0"},
                   {"x", std::to_string(r.x)}, {"y", std::to_string(r.y)}, {"w", std::to_string(r.w)},
                   {"h", std::to_string(r.h)}, {"vw", std::to_string(r.vw())}, {"vh", std::to_string(r.vh())},
                   {"fps", std::to_string(fps)}, {"stall_ms", std::to_string(blank_timeout_ms + 1000)}});
            layer_ = true;
        }
        if (duplicate) {
            if (repeats_)
                queue({{"op", "\"repeat\""}, {"ref", "1"}});
            return;
        }
        out_ += cr::frame_head(1, id, {}, atlas.size());
        out_.append(reinterpret_cast<const char *>(atlas.data()), atlas.size());
    }

    bool ready = false, shown = false;

private:
    void queue(const std::vector<std::pair<std::string, std::string>> &json)
    {
        out_ += cr::encode(cr::kJson, cr::json_object(json));
    }

    int fd_;
    std::string in_, out_;
    size_t sent_ = 0;
    bool layer_ = false, repeats_ = false;
};

Feed::Feed(const std::string &render_path, unsigned fps, Connect connect)
    : render_path_(render_path), connect_(std::move(connect)), fps_(fps) {}
Feed::~Feed() = default;

void Feed::withdraw()
{
    // Closing the connection also drops a layer whose in-flight frame is backpressured.
    renderer_.reset();
    active_bounds_ = {};
    next_frame_ = 0;
    last_picture_ = 0;
    last_atlas_.clear();
}

bool Feed::layout(const Layout &next, int64_t now)
{
    if (has_layout_ && next.revision < layout_.revision)
        return false;
    const auto &a = layout_.rect;
    const auto &b = next.rect;
    if (!has_layout_ || next.revision != layout_.revision || next.visible != layout_.visible || next.target != layout_.target ||
        next.intro != layout_.intro || a.x != b.x || a.y != b.y || a.w != b.w || a.h != b.h) {
        withdraw();
        reconnect_at_ = 0;
        layout_at_ = now;
        if (!layout_.active() && next.active())
            started_at_ = now;
        layout_ = next;
        has_layout_ = true;
        state_ = next.active() ? State::waiting : State::offline;
    }
    return true;
}

void Feed::disconnect()
{
    withdraw();
    has_layout_ = false;
    layout_ = {};
    state_ = State::offline;
}

void Feed::update(int64_t now, int64_t last_packet, int64_t blank_since, const Picture &picture)
{
    const auto &rect = layout_.rect;
    const bool lapsed = now - std::max(started_at_, last_packet) >= packet_timeout_ms;
    const bool blank = blank_since && now - blank_since >= blank_timeout_ms;
    if (!layout_.active() || layout_.intro || lapsed || blank) {
        if (renderer_) {
            withdraw();
            layout_at_ = now;
        }
        state_ = !layout_.active() || (!layout_.intro && lapsed) ? State::offline : State::waiting;
        return;
    }
    const bool fresh = picture.at > layout_at_ && now - picture.at < packet_timeout_ms &&
                       (!blank_since || picture.at >= blank_since);
    if (!renderer_ && fresh && now >= reconnect_at_) {
        const int fd = connect_(render_path_);
        if (fd >= 0)
            renderer_.reset(new RenderVideo(fd));
        else
            reconnect_at_ = now + 500;
    }
    if (!renderer_) {
        state_ = State::waiting;
        return;
    }
    if (!renderer_->poll()) {
        withdraw();
        reconnect_at_ = now + 500;
        layout_at_ = now;
        state_ = State::waiting;
        return;
    }
    const auto fps = effective_fps(rect, fps_);
    if (renderer_->ready && renderer_->idle() && fresh && now >= next_frame_ && picture.at > last_picture_) {
        const auto video = cover(picture.view(), rect, atlas_, &active_bounds_);
        const auto &a = video.active, &c = video.crop;
        const std::array<unsigned, 12> geometry{{picture.w, picture.h, a.x, a.y, a.w, a.h,
                                                 c.x, c.y, c.w, c.h, rect.vw(), rect.vh()}};
        if (geometry != last_video_geometry_) {
            std::fprintf(stderr, "carplay: src=%ux%u active=%u,%u,%u,%u crop=%u,%u,%u,%u dst=%ux%u\n",
                         picture.w, picture.h, a.x, a.y, a.w, a.h, c.x, c.y, c.w, c.h, rect.vw(), rect.vh());
            last_video_geometry_ = geometry;
        }
        renderer_->frame(layout_, fps, ++frame_id_, atlas_, atlas_ == last_atlas_);
        last_atlas_.swap(atlas_);
        next_frame_ = now + (1000 + fps - 1) / fps;
        last_picture_ = picture.at;
    }
    state_ = renderer_->shown && !last_atlas_.empty() ? State::ready : State::waiting;
}

std::string Feed::state_line() const
{
    const bool ready = state_ == State::ready;
    const auto &rect = layout_.rect;
    return "{\"type\":\"state\",\"revision\":" + std::to_string(layout_.revision) +
           ",\"state\":\"" + (ready ? "ready" : state_ == State::waiting ? "waiting" : "offline") +
           "\",\"width\":" + std::to_string(ready ? rect.vw() : 0) +
           ",\"height\":" + std::to_string(ready ? rect.vh() : 0) +
           ",\"fps\":" + std::to_string(ready ? effective_fps(rect, fps_) : 0) + "}\n";
}

} // namespace carplay
