#pragma once

#include "cluster_render/protocol.h"
#include "decoder.h"

#include <array>

namespace carplay {

constexpr int64_t packet_timeout_ms = 6000;
constexpr int64_t blank_timeout_ms = 8000;

struct Rect {
    unsigned x = 0, y = 0, w = 0, h = 0;
    bool usable() const { return w >= 64 && h >= 32; }
    unsigned vw() const { return (w < 1920 ? w : 1920) & ~3u; }
    unsigned vh() const { return (h < 720 ? h : 720) & ~3u; }
};

struct Layout {
    uint64_t revision = 0;
    bool visible = false, intro = false;
    Rect rect;
    std::string target;
    bool active() const { return visible && rect.usable(); }
};

bool parse_layout(const std::string &line, Layout &layout);
bool is_uniform(const Nv12 &frame);
Rect detect_active_bounds(const Nv12 &frame);
struct ActiveBounds {
    unsigned frame_w = 0, frame_h = 0;
    Rect rect, expansion;
    unsigned matches = 0;
};
struct VideoCrop {
    Rect active, crop;
};
VideoCrop cover(const Nv12 &frame, const Rect &rect, std::vector<uint8_t> &atlas,
                ActiveBounds *previous = nullptr);

struct Picture {
    std::vector<uint8_t> bytes;
    unsigned w = 0, h = 0, pitch = 0;
    int64_t at = 0;

    Nv12 view() const { return {bytes.data(), bytes.data() + pitch * h, w, h, pitch}; }
    void copy(const Nv12 &frame, int64_t ms);
};

class RenderVideo;
int connect_renderer(const std::string &path);

class Feed {
public:
    using Connect = std::function<int(const std::string &)>;
    explicit Feed(const std::string &render_path, unsigned fps, Connect connect = connect_renderer);
    ~Feed();
    bool layout(const Layout &next, int64_t now);
    void disconnect();
    void update(int64_t now, int64_t last_packet, int64_t blank_since, const Picture &picture);
    std::string state_line() const;
    bool wants_stream() const { return layout_.active(); }

private:
    void withdraw();

    enum class State { offline, waiting, ready };
    Layout layout_;
    std::string render_path_;
    Connect connect_;
    State state_ = State::offline;
    unsigned fps_;
    int64_t layout_at_ = 0, started_at_ = 0, next_frame_ = 0, last_picture_ = 0;
    int64_t reconnect_at_ = 0;
    uint64_t frame_id_ = 0;
    bool has_layout_ = false;
    std::unique_ptr<RenderVideo> renderer_;
    std::vector<uint8_t> atlas_, last_atlas_;
    ActiveBounds active_bounds_;
    std::array<unsigned, 12> last_video_geometry_{};
};

} // namespace carplay
