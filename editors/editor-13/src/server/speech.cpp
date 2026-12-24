// Offline caption worker. Its input is little-endian 16 kHz mono float audio.
// Write one UTF-8 caption per line with times relative to the source trim.
#include "whisper.h"
#include <algorithm>
#include <cmath>
#include <fstream>
#include <iostream>
#include <memory>
#include <string>
#include <vector>

static bool audible(const float *samples, int count) {
    for (int i = 0; i < count; ++i)
        if (std::abs(samples[i]) > 0.003f) return true;
    return false;
}

int main(int argc, char **argv) {
    if (argc != 4) return 1;
    std::ifstream input(argv[3], std::ios::binary);
    if (!input) return 2;

    auto options = whisper_context_default_params();
    options.use_gpu = false;
    std::unique_ptr<whisper_context, decltype(&whisper_free)> ctx(
        whisper_init_from_file_with_params(argv[1], options), whisper_free);
    if (!ctx) return 3;
    auto params = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
    params.n_threads = 3;
    params.language = argv[2];
    params.print_realtime = params.print_progress = params.print_timestamps = false;
    params.no_context = true;
    params.token_timestamps = true;
    params.max_len = 38;
    params.split_on_word = true;
    params.greedy.best_of = 1;
    params.temperature_inc = 0;

    constexpr int rate = WHISPER_SAMPLE_RATE;
    constexpr int per_tick = rate / 100;
    std::vector<float> audio(180 * rate);
    int64_t offset = 0;
    while (input) {
        input.read(reinterpret_cast<char *>(audio.data()), audio.size() * sizeof(float));
        const int n = input.gcount() / sizeof(float);
        if (!n) break;
        if (audible(audio.data(), n)) {
            if (whisper_full(ctx.get(), params, audio.data(), n) != 0) return 4;
            for (int i = 0; i < whisper_full_n_segments(ctx.get()); i++) {
                const auto a = std::max<int64_t>(0, whisper_full_get_segment_t0(ctx.get(), i));
                const auto b = std::min<int64_t>(n / per_tick, whisper_full_get_segment_t1(ctx.get(), i));
                if (b <= a || !audible(audio.data() + a * per_tick, (b-a) * per_tick)) continue;
                std::string text = whisper_full_get_segment_text(ctx.get(), i);
                for (char &c : text) if (c == '\t' || c == '\r' || c == '\n') c = ' ';
                std::cout << (a + offset) << '\t' << (b + offset) << '\t' << text << '\n';
            }
        }
        offset += n / per_tick;
    }
    return input.bad() ? 5 : 0;
}
